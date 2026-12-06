#!/usr/bin/env node
/**
 * Matchá NZ — Klaviyo-style time-window segments + conditional flows.
 * Hard-scoped to store_56c01479… only.
 *
 * Env: DATABASE_URL
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createRequire } from "node:module";

const STORE_ID = "store_56c01479c0c8482c947876cabd0f4350";
const DATABASE_URL = process.env.DATABASE_URL || "";
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const root = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "..",
);
const { getMessagingService } = await import(
  pathToFileURL(path.join(root, "packages/db/dist/index.js")).href
);
void require;
process.env.DATABASE_URL = DATABASE_URL;
const service = getMessagingService();

const SENDER = {
  sender_name_override: "The Matchá",
  sender_email_override: "info@thematcha.co.nz",
};

function placedOrderCondition(stepId, falseBranch, name = "Has Placed Order?") {
  return {
    type: "condition",
    step_id: stepId,
    name,
    check_event_types_since_start: ["order.placed"],
    exclude_trigger_order: true,
    // Yes (ordered) → end. No → continue.
    true_branch: [],
    false_branch: falseBranch,
  };
}

function emailStep(partial) {
  return {
    type: "email",
    step_status: "live",
    ...SENDER,
    skip_if_event_types_since_start: ["order.placed"],
    ...partial,
  };
}

async function ensureSegment({ name, description, rules, status = "active" }) {
  const existing = await service.listEmailSegments({ store_id: STORE_ID });
  const hit = existing.find((s) => String(s.name) === name && !s.deleted_at);
  if (hit) {
    await service.updateEmailSegments({
      id: hit.id,
      description,
      rules,
      status,
    });
    return service.retrieveEmailSegment(String(hit.id));
  }
  const [created] = await service.createEmailSegments([
    { name, description, rules, status, store_id: STORE_ID },
  ]);
  return created;
}

async function archiveIfExists(names) {
  const existing = await service.listEmailSegments({ store_id: STORE_ID });
  for (const name of names) {
    const hit = existing.find((s) => String(s.name) === name && !s.deleted_at);
    if (!hit) continue;
    await service.updateEmailSegments({
      id: hit.id,
      status: "draft",
      name: String(hit.name).startsWith("[secondary]")
        ? hit.name
        : `[secondary] ${hit.name}`,
      description:
        `${hit.description || ""}\n\nArchived as secondary (not campaign primary). Prefer Engaged 90 / purchase-recency segments.`.trim(),
    });
    console.log("archived secondary", hit.name);
  }
}

console.log("recompute spend/last_order…");
await service.recomputeSubscriberSpend({ storeId: STORE_ID });
console.log("recompute engagement…");
await service.recomputeSubscriberEngagement({ storeId: STORE_ID });

// Demote earlier RFM-only primaries
await archiveIfExists([
  "Matchá · All subscribed",
  "Matchá · Never purchased",
  "Matchá · Buyers",
  "Matchá · One-time buyers",
  "Matchá · Repeat buyers",
]);

const segments = {};

segments.engaged30 = await ensureSegment({
  name: "Matchá · Engaged 30",
  description:
    "Campaign primary (tight). Opened/clicked in 30d OR subscribed in last 15d.",
  rules: {
    match: "any",
    conditions: [
      {
        field: "properties.last_engaged_at",
        operator: "within_days",
        value: 30,
      },
      { field: "subscribed_at", operator: "within_days", value: 15 },
    ],
  },
});
segments.engaged60 = await ensureSegment({
  name: "Matchá · Engaged 60",
  description: "Opened/clicked in 60d OR subscribed in last 30d.",
  rules: {
    match: "any",
    conditions: [
      {
        field: "properties.last_engaged_at",
        operator: "within_days",
        value: 60,
      },
      { field: "subscribed_at", operator: "within_days", value: 30 },
    ],
  },
});
segments.engaged90 = await ensureSegment({
  name: "Matchá · Engaged 90",
  description:
    "DEFAULT campaign audience. Opened/clicked in 90d OR subscribed in last 45d. Exclude Unengaged 90.",
  rules: {
    match: "any",
    conditions: [
      {
        field: "properties.last_engaged_at",
        operator: "within_days",
        value: 90,
      },
      { field: "subscribed_at", operator: "within_days", value: 45 },
    ],
  },
});
segments.engaged180 = await ensureSegment({
  name: "Matchá · Engaged 180",
  description:
    "Warm-up / broader reach. Opened/clicked in 180d OR subscribed in last 90d.",
  rules: {
    match: "any",
    conditions: [
      {
        field: "properties.last_engaged_at",
        operator: "within_days",
        value: 180,
      },
      { field: "subscribed_at", operator: "within_days", value: 90 },
    ],
  },
});
segments.unengaged90 = await ensureSegment({
  name: "Matchá · Unengaged 90",
  description:
    "Can receive email, received ≥3 messages, subscribed >90d ago, and days_since_last_engaged > 90 (includes never-opened after sends). Exclude from regular campaigns.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      {
        field: "properties.emails_received_count",
        operator: "greater_than",
        value: 2,
      },
      { field: "subscribed_at", operator: "older_than_days", value: 90 },
      {
        field: "properties.days_since_last_engaged",
        operator: "greater_than",
        value: 90,
      },
    ],
  },
});

segments.recentBuyers = await ensureSegment({
  name: "Matchá · Recent buyers (≤90d)",
  description: "Purchase recency: last_order_at within 90 days.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "greater_than", value: 0 },
      { field: "properties.last_order_at", operator: "within_days", value: 90 },
    ],
  },
});
segments.atRisk = await ensureSegment({
  name: "Matchá · At-risk buyers (90–180d)",
  description: "Had orders; last purchase older than 90d (and typically ≤180).",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "greater_than", value: 0 },
      {
        field: "properties.last_order_at",
        operator: "older_than_days",
        value: 90,
      },
      {
        field: "properties.last_order_at",
        operator: "within_days",
        value: 180,
      },
    ],
  },
});
segments.lapsed = await ensureSegment({
  name: "Matchá · Win-back / Lapsed (>180d)",
  description: "Past buyers with last_order_at older than 180 days.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "greater_than", value: 0 },
      {
        field: "properties.last_order_at",
        operator: "older_than_days",
        value: 180,
      },
    ],
  },
});
segments.neverPurchased = await ensureSegment({
  name: "Matchá · Never purchased (secondary)",
  description: "Secondary. Prefer Engaged ∩ Never purchased for campaigns.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "equals", value: 0 },
    ],
  },
});
segments.vip = await ensureSegment({
  name: "Matchá · VIP ($200+ spent)",
  description: "Secondary value tier by lifetime spend (NZD), not engagement.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      {
        field: "properties.total_spent",
        operator: "greater_than",
        value: 199.99,
      },
    ],
  },
});
segments.popup = await ensureSegment({
  name: "Matchá · Popup / welcome offer signups",
  description: "Joined via storefront welcome popup.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      {
        field: "subscription_source",
        operator: "equals",
        value: "storefront-form",
      },
    ],
  },
});

for (const [key, seg] of Object.entries(segments)) {
  if (String(seg.name).startsWith("[draft]")) continue;
  const preview = await service.refreshEmailSegmentMembers(String(seg.id));
  console.log("segment", seg.name, "→", preview.count);
  segments[key] = { ...seg, estimated_count: preview.count };
}

// ---- Flows with live Has Placed Order? conditions ----
const flows = await service.listEmailFlows({ store_id: STORE_ID });
const byTrigger = Object.fromEntries(
  flows.map((f) => [String(f.trigger_event), f]),
);
const byName = Object.fromEntries(flows.map((f) => [String(f.name), f]));

const welcome =
  byName["Welcome · new subscribers"] || byTrigger["newsletter.subscribed"];
if (welcome) {
  await service.updateEmailFlows({
    id: welcome.id,
    name: "Welcome · new subscribers",
    status: "active",
    trigger_event: "newsletter.subscribed",
    reentry_mode: "never",
    message_kind: "marketing",
    steps: [
      emailStep({
        name: "Welcome + MORI10",
        step_id: "email_welcome_1",
        template_id: "emtpl_f8dff695297385f4505b2631",
        subject_override: "Welcome to The Matchá — here’s 10% off",
        preview_text_override: "MORI10 for your first Mori Series ritual.",
        enable_utm: true,
        utm_source: "email",
        utm_medium: "flow",
        utm_campaign: "welcome",
        skip_if_event_types_since_start: [], // first email always sends
      }),
      { type: "delay", unit: "days", duration: 2, step_id: "delay_welcome_2" },
      placedOrderCondition("cond_welcome_ordered_1", [
        emailStep({
          name: "How we brew",
          step_id: "email_welcome_2",
          template_id: "emtpl_75fbe3171bdb42978e41e4be",
          subject_override: "How we take Matchá from farm to your cup",
          preview_text_override:
            "Three quiet minutes that change your morning.",
          enable_utm: true,
          utm_campaign: "welcome-education",
        }),
        {
          type: "delay",
          unit: "days",
          duration: 3,
          step_id: "delay_welcome_3",
        },
        placedOrderCondition("cond_welcome_ordered_2", [
          emailStep({
            name: "MORI10 reminder",
            step_id: "email_welcome_3",
            template_id: "emtpl_04180a36b297b2e4d83bbf6f",
            subject_override: "Your 10% welcome still open — MORI10",
            preview_text_override:
              "A gentle nudge before your first tin ships.",
            enable_utm: true,
            utm_campaign: "welcome-reminder",
          }),
        ]),
      ]),
    ],
    _publish: true,
  });
  console.log("updated welcome with Has Placed Order? conditions");
}

const cart =
  byName["Abandoned checkout · recover"] || byTrigger["checkout.abandoned"];
if (cart) {
  await service.updateEmailFlows({
    id: cart.id,
    name: "Abandoned checkout · recover",
    status: "active",
    trigger_event: "checkout.abandoned",
    reentry_mode: "after_duration",
    reentry_duration: 7,
    reentry_unit: "days",
    message_kind: "marketing",
    steps: [
      emailStep({
        name: "Cart #1",
        step_id: "email_cart_1",
        template_id: "emtpl_dfe49b4ba35f8e98080b29c4",
        subject_override: "Complete your order — fresh matcha is waiting 🍵",
        preview_text_override: "Your cart is saved. Finish checkout anytime.",
        skip_recently_emailed: true,
        skip_recently_emailed_hours: 12,
      }),
      { type: "delay", unit: "hours", duration: 24, step_id: "delay_cart_2" },
      placedOrderCondition("cond_cart_ordered_1", [
        emailStep({
          name: "Cart #2",
          step_id: "email_cart_2",
          template_id: "emtpl_eac3907c9c093190f2764d58",
          subject_override: "Your matcha is still waiting in the cart 🍵",
          preview_text_override:
            "One tap to finish — Mori Series won’t wait forever.",
        }),
        { type: "delay", unit: "hours", duration: 48, step_id: "delay_cart_3" },
        placedOrderCondition("cond_cart_ordered_2", [
          emailStep({
            name: "Cart #3",
            step_id: "email_cart_3",
            template_id: "emtpl_f2d593c7a4d58842a82fa673",
            subject_override: "Last look at the matcha you left behind",
            preview_text_override: "Final reminder before your cart clears.",
          }),
        ]),
      ]),
    ],
    _publish: true,
  });
  console.log("updated abandoned with order-stop conditions");
}

const post =
  byName["Post-purchase · UGC + Better Together"] || byTrigger["order.placed"];
if (post) {
  await service.updateEmailFlows({
    id: post.id,
    name: "Post-purchase · UGC + Better Together",
    status: "active",
    trigger_event: "order.placed",
    reentry_mode: "after_duration",
    reentry_duration: 30,
    reentry_unit: "days",
    message_kind: "marketing",
    steps: [
      { type: "delay", unit: "days", duration: 4, step_id: "delay_ugc" },
      emailStep({
        name: "UGC voucher ask",
        step_id: "email_ugc",
        template_id: "emtpl_b5690103ad5571c16509c308",
        subject_override: "PSA: Your matcha is camera-ready. So is your $10.",
        preview_text_override:
          "Share your The Matchá moment, tag us, and we’ll DM a $10 voucher.",
        // Don't skip on the triggering order; only a repurchase.
        skip_if_event_types_since_start: ["order.placed"],
      }),
      { type: "delay", unit: "days", duration: 6, step_id: "delay_bt" },
      placedOrderCondition(
        "cond_post_repurchase",
        [
          emailStep({
            name: "Next tin thank-you (15%)",
            step_id: "email_better_together",
            template_id: "emtpl_2909f32617d9e55fedcb6af1",
            subject_override: "For your next tin — 15% off with MATCHABACK15",
            preview_text_override:
              "When the whisk calls again: 15% off with MATCHABACK15.",
          }),
        ],
        "Has Placed Another Order?",
      ),
    ],
    _publish: true,
  });
  console.log("updated post-purchase with repurchase stop → MATCHABACK15");
}

const winback =
  byName["Win-back · inactive customers"] || byTrigger["customer.inactive"];
if (winback) {
  await service.updateEmailFlows({
    id: winback.id,
    name: "Win-back · inactive customers (90d+)",
    status: "active",
    trigger_event: "customer.inactive",
    // Replenishment sample median ~25d (n=11) underpowered; consumable playbook = 90d entry.
    trigger_delay_hours: 0,
    trigger_conditions: {
      match: "all",
      conditions: [
        {
          field: "customer.days_since_last_order",
          operator: "greater_than",
          value: "89",
        },
        {
          field: "customer.orders_count",
          operator: "greater_than",
          value: "0",
        },
      ],
    },
    reentry_mode: "after_duration",
    reentry_duration: 90,
    reentry_unit: "days",
    message_kind: "marketing",
    steps: [
      emailStep({
        name: "Win-back #1 inspiration",
        step_id: "email_wb_1",
        template_id: "emtpl_59d352a22822925ceb352606",
        subject_override: "Your Matchá ritual is calling 🍵",
        preview_text_override:
          "Rediscover Mori Series favourites when you’re ready.",
        skip_if_event_types_since_start: [],
      }),
      { type: "delay", unit: "days", duration: 7, step_id: "delay_wb_2" },
      placedOrderCondition("cond_wb_ordered_1", [
        emailStep({
          name: "Win-back #2 offer (15%)",
          step_id: "email_wb_2",
          template_id: "emtpl_635412cf8a3cbd2d6b83b045",
          subject_override: "A little something for your return — 15% off",
          preview_text_override: "Welcome back with 15% off your next order.",
        }),
        { type: "delay", unit: "days", duration: 5, step_id: "delay_wb_3" },
        placedOrderCondition("cond_wb_ordered_2", [
          emailStep({
            name: "Win-back #3 last chance",
            step_id: "email_wb_3",
            template_id: "emtpl_1965ffa93a6e63810cb98ba8",
            subject_override: "Last reminder — your 15% off awaits",
            preview_text_override: "MATCHABACK15 before it lapses.",
          }),
        ]),
      ]),
    ],
    _publish: true,
  });
  console.log("updated win-back with 90d gate + order-stop conditions");
}

console.log(
  JSON.stringify(
    {
      ok: true,
      segments: Object.fromEntries(
        Object.entries(segments).map(([k, v]) => [
          k,
          {
            id: v.id,
            name: v.name,
            count: v.estimated_count,
            status: v.status,
          },
        ]),
      ),
    },
    null,
    2,
  ),
);
