#!/usr/bin/env node
/**
 * Matchá NZ — professional EDM bootstrap:
 * segments + expanded welcome/abandon/post-purchase flows + templates.
 *
 * Env: DATABASE_URL
 * Run: node scripts/setup-matcha-edm.mjs
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createRequire } from "node:module";
import { createId } from "../packages/core/dist/ids.js";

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
const distEntry = path.join(root, "packages/db/dist/index.js");

const { getMessagingService } = await import(pathToFileURL(distEntry).href);
void require;
process.env.DATABASE_URL = DATABASE_URL;
const service = getMessagingService();

const SENDER = {
  sender_name_override: "The Matchá",
  sender_email_override: "info@thematcha.co.nz",
};

function replaceOnce(haystack, needle, replacement) {
  const i = haystack.indexOf(needle);
  if (i < 0) return { html: haystack, ok: false };
  return {
    html:
      haystack.slice(0, i) + replacement + haystack.slice(i + needle.length),
    ok: true,
  };
}

function rewriteWelcomeShell(html, { headline, paragraphs, codeBlockHtml }) {
  let out = html;
  let r = replaceOnce(
    out,
    "Experience <em>the</em> True Taste of <em>Matchá</em>",
    headline,
  );
  out = r.html;
  // Collapse the multi-paragraph intro into our copy block after <h1>…</h1>
  out = out.replace(
    /<h1>[\s\S]*?<\/h1><p><br\/><\/p><p>[\s\S]*?<\/p><p><br\/><\/p><p class="p1 mcePastedContent">[\s\S]*?<\/p><p class="p1 mcePastedContent">[\s\S]*?<\/p><p><br\/><\/p>/,
    `<h1>${headline}</h1><p><br/></p>${paragraphs}<p><br/></p>`,
  );
  if (codeBlockHtml) {
    out = out.replace(
      /Your code:\s*<[^>]*>[\s\S]*?MORI10[\s\S]*?<\/[^>]+>/,
      codeBlockHtml,
    );
    // Fallback: strip MORI10 code callout if we want a non-discount email
    if (codeBlockHtml === "") {
      out = out.replace(
        /<p[^>]*>[\s\S]*?Your code:[\s\S]*?MORI10[\s\S]*?<\/p>/gi,
        "",
      );
      out = out.replace(/\(Use it at checkout[\s\S]*?first order\)/gi, "");
    }
  }
  return out;
}

async function ensureSegment({ name, description, rules }) {
  const existing = await service.listEmailSegments({ store_id: STORE_ID });
  const hit = existing.find((s) => String(s.name) === name && !s.deleted_at);
  if (hit) {
    await service.updateEmailSegments({
      id: hit.id,
      description,
      rules,
      status: "active",
    });
    const refreshed = await service.retrieveEmailSegment(String(hit.id));
    console.log("segment updated", name, refreshed.estimated_count);
    return refreshed;
  }
  const [created] = await service.createEmailSegments([
    {
      name,
      description,
      rules,
      status: "active",
      store_id: STORE_ID,
    },
  ]);
  console.log("segment created", name, created.estimated_count);
  return created;
}

async function cloneTemplate({
  sourceId,
  name,
  subject,
  previewText,
  mutateHtml,
}) {
  const source = await service.retrieveEmailTemplate(sourceId);
  let html = String(source.html_content || "");
  if (mutateHtml) html = mutateHtml(html);
  const [created] = await service.createEmailTemplates([
    {
      id: createId("emtpl"),
      name,
      subject,
      preview_text: previewText,
      html_content: html,
      text_content: source.text_content || null,
      category: "flow",
      is_active: true,
      store_id: STORE_ID,
      variables: source.variables || {},
    },
  ]);
  console.log("template", created.id, name);
  return created;
}

async function activateTemplate(id) {
  await service.updateEmailTemplates({ id, is_active: true });
}

// --- Segments ---
const segments = {};
segments.all = await ensureSegment({
  name: "Matchá · All subscribed",
  description: "Everyone who can currently receive marketing email.",
  rules: {
    match: "all",
    conditions: [{ field: "subscribed", operator: "equals", value: true }],
  },
});
segments.nonBuyers = await ensureSegment({
  name: "Matchá · Never purchased",
  description: "Subscribed profiles with 0 Shopify orders — nurture & convert.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "equals", value: 0 },
    ],
  },
});
segments.buyers = await ensureSegment({
  name: "Matchá · Buyers",
  description: "At least one paid order.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "greater_than", value: 0 },
    ],
  },
});
segments.oneTime = await ensureSegment({
  name: "Matchá · One-time buyers",
  description: "Exactly one order — prime for Better Together / 2nd tin.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "equals", value: 1 },
    ],
  },
});
segments.repeat = await ensureSegment({
  name: "Matchá · Repeat buyers",
  description: "2+ orders — loyalty & replenishment.",
  rules: {
    match: "all",
    conditions: [
      { field: "subscribed", operator: "equals", value: true },
      { field: "properties.order_count", operator: "greater_than", value: 1 },
    ],
  },
});
segments.vip = await ensureSegment({
  name: "Matchá · VIP ($200+ spent)",
  description: "Lifetime value customers (NZD 200+).",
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

// --- Templates ---
const welcome2 = await cloneTemplate({
  sourceId: "emtpl_f8dff695297385f4505b2631",
  name: "Welcome #2 · How we brew · template",
  subject: "How we take Matchá from farm to your cup",
  previewText: "Three quiet minutes that change your morning ritual.",
  mutateHtml: (html) => {
    let out = html;
    out = out.replace(
      /Experience <em>the<\/em> True Taste of <em>Matchá<\/em>/g,
      "From farm to cup — your ritual starts here",
    );
    out = out.replace(
      /We’re excited to share the authentic taste of premium Japanese matcha with you\./g,
      "You’ve got MORI10 — here’s how to make every serve taste like the tasting room.",
    );
    out = out.replace(
      /To celebrate your choice to join our[\s\S]*?first order\./g,
      "Whisk 2g of Mori Series with 70°C water for 20 seconds until foam forms. Sip unsweetened first — then decide if milk belongs in your cup.",
    );
    out = out.replace(
      /Your code:\s*<\/?[^>]*>\s*MORI10/gi,
      "Pro tip from the farm",
    );
    out = out.replace(/MORI10/g, "MORI10 still waiting");
    out = out.replace(/>Shop Now</g, ">Explore Mori Series<");
    return out;
  },
});

const welcome3 = await cloneTemplate({
  sourceId: "emtpl_f8dff695297385f4505b2631",
  name: "Welcome #3 · MORI10 reminder · template",
  subject: "Your 10% welcome still open — MORI10",
  previewText: "A gentle nudge before your first Mori tin ships.",
  mutateHtml: (html) => {
    let out = html;
    out = out.replace(
      /Experience <em>the<\/em> True Taste of <em>Matchá<\/em>/g,
      "Still thinking it over?",
    );
    out = out.replace(
      /We’re excited to share the authentic taste of premium Japanese matcha with you\./g,
      "Your welcome code MORI10 is ready whenever you are — one use, first order only.",
    );
    out = out.replace(
      /To celebrate your choice to join our[\s\S]*?first order\./g,
      "Most first orders start with Mori Series ceremonial — bright, calm, and built for everyday ritual.",
    );
    return out;
  },
});

const cart2 = await cloneTemplate({
  sourceId: "emtpl_dfe49b4ba35f8e98080b29c4",
  name: "Abandoned cart #2 · Still in your cart · template",
  subject: "Your matcha is still waiting in the cart 🍵",
  previewText: "One tap to finish checkout — tin, whisk, ritual.",
  mutateHtml: (html) => {
    let out = html;
    out = out.replace(
      /Complete your order today/gi,
      "Your cart is holding your matcha",
    );
    out = out.replace(
      /Fresh matcha, crafted for you, is just a click away\./gi,
      "We saved your selection. Complete checkout when you’re ready — stock moves quickly on Mori Series.",
    );
    return out;
  },
});

const cart3 = await cloneTemplate({
  sourceId: "emtpl_dfe49b4ba35f8e98080b29c4",
  name: "Abandoned cart #3 · Last nudge · template",
  subject: "Last look at the matcha you left behind",
  previewText: "Before your cart clears — ceremonial grade, NZ-ready shipping.",
  mutateHtml: (html) => {
    let out = html;
    out = out.replace(/Complete your order today/gi, "Last call on your cart");
    out = out.replace(
      /Fresh matcha, crafted for you, is just a click away\./gi,
      "This is our final reminder. If Mori Series is meant to be in your kitchen, finish checkout today.",
    );
    return out;
  },
});

await activateTemplate("emtpl_2909f32617d9e55fedcb6af1"); // Better Together

// --- Flows ---
const flows = await service.listEmailFlows({ store_id: STORE_ID });
const byName = Object.fromEntries(flows.map((f) => [String(f.name), f]));

const welcomeFlow = byName["Welcome new contacts"];
if (welcomeFlow) {
  await service.updateEmailFlows({
    id: welcomeFlow.id,
    name: "Welcome · new subscribers",
    status: "active",
    trigger_event: "newsletter.subscribed",
    reentry_mode: "never",
    message_kind: "marketing",
    steps: [
      {
        name: "Welcome + MORI10",
        type: "email",
        step_id: "email_welcome_1",
        step_status: "live",
        template_id: "emtpl_f8dff695297385f4505b2631",
        subject_override: "Welcome to The Matchá — here’s 10% off",
        preview_text_override: "MORI10 for your first Mori Series ritual.",
        enable_utm: true,
        utm_source: "email",
        utm_medium: "flow",
        utm_campaign: "welcome",
        ...SENDER,
      },
      { type: "delay", unit: "days", duration: 2, step_id: "delay_welcome_2" },
      {
        name: "How we brew",
        type: "email",
        step_id: "email_welcome_2",
        step_status: "live",
        template_id: welcome2.id,
        subject_override: "How we take Matchá from farm to your cup",
        preview_text_override: "Three quiet minutes that change your morning.",
        enable_utm: true,
        utm_campaign: "welcome-education",
        ...SENDER,
      },
      { type: "delay", unit: "days", duration: 3, step_id: "delay_welcome_3" },
      {
        name: "MORI10 reminder",
        type: "email",
        step_id: "email_welcome_3",
        step_status: "live",
        template_id: welcome3.id,
        subject_override: "Your 10% welcome still open — MORI10",
        preview_text_override: "A gentle nudge before your first tin ships.",
        enable_utm: true,
        utm_campaign: "welcome-reminder",
        skip_if_event_types_since_start: ["order.placed"],
        ...SENDER,
      },
    ],
    _publish: true,
  });
  console.log("flow updated welcome");
}

const cartFlow = byName["Recover abandoned carts"];
if (cartFlow) {
  await service.updateEmailFlows({
    id: cartFlow.id,
    name: "Abandoned checkout · recover",
    status: "active",
    trigger_event: "checkout.abandoned",
    reentry_mode: "after_duration",
    reentry_duration: 7,
    reentry_unit: "days",
    message_kind: "marketing",
    steps: [
      {
        name: "Cart #1",
        type: "email",
        step_id: "email_cart_1",
        step_status: "live",
        template_id: "emtpl_dfe49b4ba35f8e98080b29c4",
        subject_override: "Complete your order — fresh matcha is waiting 🍵",
        preview_text_override: "Your cart is saved. Finish checkout anytime.",
        skip_if_event_types_since_start: ["order.placed"],
        skip_recently_emailed: true,
        skip_recently_emailed_hours: 12,
        ...SENDER,
      },
      { type: "delay", unit: "hours", duration: 24, step_id: "delay_cart_2" },
      {
        name: "Cart #2",
        type: "email",
        step_id: "email_cart_2",
        step_status: "live",
        template_id: cart2.id,
        subject_override: "Your matcha is still waiting in the cart 🍵",
        preview_text_override:
          "One tap to finish — Mori Series won’t wait forever.",
        skip_if_event_types_since_start: ["order.placed"],
        ...SENDER,
      },
      { type: "delay", unit: "hours", duration: 48, step_id: "delay_cart_3" },
      {
        name: "Cart #3",
        type: "email",
        step_id: "email_cart_3",
        step_status: "live",
        template_id: cart3.id,
        subject_override: "Last look at the matcha you left behind",
        preview_text_override: "Final reminder before your cart clears.",
        skip_if_event_types_since_start: ["order.placed"],
        ...SENDER,
      },
    ],
    _publish: true,
  });
  console.log("flow updated abandoned cart");
}

const postFlow =
  byName[
    "Post Purchase - ask for posting review on ins/tiktok tag us to get voucher"
  ];
if (postFlow) {
  await service.updateEmailFlows({
    id: postFlow.id,
    name: "Post-purchase · UGC + Better Together",
    status: "active",
    trigger_event: "order.placed",
    reentry_mode: "after_duration",
    reentry_duration: 30,
    reentry_unit: "days",
    message_kind: "marketing",
    steps: [
      { type: "delay", unit: "days", duration: 4, step_id: "delay_ugc" },
      {
        name: "UGC voucher ask",
        type: "email",
        step_id: "email_ugc",
        step_status: "live",
        template_id: "emtpl_b5690103ad5571c16509c308",
        subject_override: "PSA: Your matcha is camera-ready. So is your $10.",
        preview_text_override:
          "Share your The Matchá moment, tag us, and we’ll DM a $10 voucher.",
        sender_name_override: "The Matchá",
        sender_email_override: "info@thematcha.co.nz",
      },
      { type: "delay", unit: "days", duration: 6, step_id: "delay_bt" },
      {
        name: "Next tin thank-you (15%)",
        type: "email",
        step_id: "email_better_together",
        step_status: "live",
        template_id: "emtpl_2909f32617d9e55fedcb6af1",
        subject_override: "For your next tin — 15% off with MATCHABACK15",
        preview_text_override:
          "When the whisk calls again: 15% off with MATCHABACK15.",
        ...SENDER,
      },
    ],
    _publish: true,
  });
  console.log("flow updated post-purchase");
}

const winback = byName["Recover lost customers"];
if (winback) {
  await service.updateEmailFlows({
    id: winback.id,
    name: "Win-back · inactive customers",
    status: "active",
    trigger_event: "customer.inactive",
    reentry_mode: "after_duration",
    reentry_duration: 60,
    reentry_unit: "days",
    message_kind: "marketing",
    steps: [
      {
        name: "Win-back #1 inspiration",
        type: "email",
        step_id: "email_wb_1",
        step_status: "live",
        template_id: "emtpl_59d352a22822925ceb352606",
        subject_override: "Your Matchá ritual is calling 🍵",
        preview_text_override:
          "Rediscover Mori Series favourites when you’re ready.",
        ...SENDER,
      },
      { type: "delay", unit: "days", duration: 7, step_id: "delay_wb_2" },
      {
        name: "Win-back #2 offer",
        type: "email",
        step_id: "email_wb_2",
        step_status: "live",
        template_id: "emtpl_635412cf8a3cbd2d6b83b045",
        subject_override: "A little something for your return — 15% off",
        preview_text_override: "Welcome back with 15% off your next order.",
        skip_if_event_types_since_start: ["order.placed"],
        ...SENDER,
      },
      { type: "delay", unit: "days", duration: 5, step_id: "delay_wb_3" },
      {
        name: "Win-back #3 last chance",
        type: "email",
        step_id: "email_wb_3",
        step_status: "live",
        template_id: "emtpl_1965ffa93a6e63810cb98ba8",
        subject_override: "Last reminder — your 15% off awaits",
        preview_text_override: "MATCHABACK15 before it lapses.",
        skip_if_event_types_since_start: ["order.placed"],
        ...SENDER,
      },
    ],
    _publish: true,
  });
  console.log("flow updated win-back");
}

console.log(
  JSON.stringify(
    {
      ok: true,
      segments: Object.fromEntries(
        Object.entries(segments).map(([k, v]) => [
          k,
          { id: v.id, name: v.name, count: v.estimated_count },
        ]),
      ),
      templates: {
        welcome2: welcome2.id,
        welcome3: welcome3.id,
        cart2: cart2.id,
        cart3: cart3.id,
      },
    },
    null,
    2,
  ),
);
