#!/usr/bin/env node
/**
 * Matchá — browse / cart / sunset / review / replenishment flows + template clones.
 * Hard-scoped to store_56c01479…
 * Env: DATABASE_URL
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
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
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
    skip_recently_emailed: true,
    skip_recently_emailed_hours: 16,
    ...partial,
  };
}

async function cloneTemplate({
  sourceId,
  name,
  subject,
  previewText,
  mutateHtml,
}) {
  const existing = (
    await service.listEmailTemplates({ store_id: STORE_ID })
  ).find((t) => String(t.name) === name && !t.deleted_at);
  if (existing) {
    await service.updateEmailTemplates({
      id: existing.id,
      subject,
      preview_text: previewText,
      is_active: true,
      ...(mutateHtml
        ? {
            html_content: mutateHtml(String(existing.html_content || "")),
          }
        : {}),
    });
    console.log("template updated", existing.id, name);
    return service.retrieveEmailTemplate(String(existing.id));
  }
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
  console.log("template created", created.id, name);
  return created;
}

async function upsertFlow(spec) {
  const flows = await service.listEmailFlows({ store_id: STORE_ID });
  const hit = flows.find(
    (f) => String(f.name) === spec.name || String(f.id) === spec.id,
  );
  if (hit) {
    await service.updateEmailFlows({
      id: hit.id,
      ...spec,
      _publish: true,
    });
    console.log("flow updated", hit.id, spec.name);
    return service.retrieveEmailFlow(String(hit.id));
  }
  const [created] = await service.createEmailFlows([
    {
      id: spec.id || createId("emflow"),
      store_id: STORE_ID,
      status: "active",
      message_kind: "marketing",
      ...spec,
    },
  ]);
  console.log("flow created", created.id, created.name);
  return created;
}

const WELCOME_HTML = "emtpl_f8dff695297385f4505b2631";
const CART_HTML = "emtpl_dfe49b4ba35f8e98080b29c4";
const UGC_HTML = "emtpl_b5690103ad5571c16509c308";
const WB_HTML = "emtpl_59d352a22822925ceb352606";

const browseTpl = await cloneTemplate({
  sourceId: WELCOME_HTML,
  name: "Browse abandon · still thinking · template",
  subject: "Still thinking about that Matchá?",
  previewText: "The tin you viewed is waiting — no rush, just a gentle nudge.",
  mutateHtml: (html) =>
    html
      .replace(
        /Experience <em>the<\/em> True Taste of <em>Matchá<\/em>/g,
        "Still browsing?",
      )
      .replace(/MORI10/g, "Mori Series")
      .replace(
        /We’re excited to share the authentic taste of premium Japanese matcha with you\./g,
        "You looked at a Matchá favourite. Whenever you’re ready, it’s here — ceremonial grade, NZ-ready.",
      ),
});

const cartTpl1 = await cloneTemplate({
  sourceId: CART_HTML,
  name: "Abandoned cart · email 1 · template",
  subject: "You left matcha in your bag 🍵",
  previewText: "Your cart is saved — finish when you’re ready.",
  mutateHtml: (html) =>
    html
      .replace(/Complete your order today/gi, "Your bag is holding matcha")
      .replace(
        /Fresh matcha, crafted for you, is just a click away\./gi,
        "Items stay in your bag for a little while. Tap through to finish when the ritual calls.",
      ),
});

const cartTpl2 = await cloneTemplate({
  sourceId: CART_HTML,
  name: "Abandoned cart · email 2 · template",
  subject: "10% off to finish your cart — MATCHACART10",
  previewText: "A small nudge with MATCHACART10 if you still want that tin.",
  mutateHtml: (html) =>
    html
      .replace(/Complete your order today/gi, "Finish your cart with 10% off")
      .replace(
        /Fresh matcha, crafted for you, is just a click away\./gi,
        "Use code MATCHACART10 at checkout for 10% off. One use, while stock lasts.",
      ),
});

const sunset1 = await cloneTemplate({
  sourceId: WB_HTML,
  name: "Sunset · last chance · template",
  subject: "Should we keep your spot in the Matchá circle?",
  previewText: "One last note — open to stay, or we’ll pause emails.",
  mutateHtml: (html) =>
    html
      .replace(
        /Your Matcha Ritual Is Calling/gi,
        "Shall we keep writing to you?",
      )
      .replace(
        /A little inspiration for your next cup\. Rediscover your favourites from the Mori Series\./gi,
        "We haven’t seen you open a note in a while. Reply or visit the shop to stay — or we’ll gently pause marketing emails.",
      ),
});

const sunset2 = await cloneTemplate({
  sourceId: WB_HTML,
  name: "Sunset · farewell offer · template",
  subject: "Last invite — 10% with MATCHASUNSET10",
  previewText: "Final offer before we pause. MATCHASUNSET10 inside.",
  mutateHtml: (html) =>
    html
      .replace(/Your Matcha Ritual Is Calling/gi, "One last cup on us")
      .replace(
        /A little inspiration for your next cup\. Rediscover your favourites from the Mori Series\./gi,
        "Use MATCHASUNSET10 for 10% off if you’d like to stay. If not, we’ll stop the marketing notes.",
      ),
});

const reviewTpl = await cloneTemplate({
  sourceId: UGC_HTML,
  name: "Review request · after delivery · template",
  subject: "How’s your Matchá tasting?",
  previewText: "A quick review helps the next cup — and REVIEW10 thanks you.",
  mutateHtml: (html) =>
    html
      .replace(
        /PSA: Your matcha is camera-ready\. So is your \$10\./gi,
        "How’s your Matchá tasting?",
      )
      .replace(
        /Share your The Matcha moment on Instagram, tag us, and we’ll DM you a \$10 voucher\./gi,
        "Leave a short product review when you can. Mention REVIEW10 in your order notes or reply — NZ$10 thank-you for verified reviews (confirm in Shopify).",
      ),
});

const replenishTpl = await cloneTemplate({
  sourceId: WELCOME_HTML,
  name: "Replenishment · tin running low · template",
  subject: "Time to refill your Mori tin?",
  previewText: "Most rituals need a fresh tin around now — we’ll keep it simple.",
  mutateHtml: (html) =>
    html
      .replace(
        /Experience <em>the<\/em> True Taste of <em>Matchá<\/em>/g,
        "Running low?",
      )
      .replace(/MORI10/g, "reorder")
      .replace(
        /We’re excited to share the authentic taste of premium Japanese matcha with you\./g,
        "It’s been about five weeks since your last order. If the whisk is getting quiet, Mori Series is ready for a refill.",
      ),
});

// Update post-purchase Better Together subject to 15% MATCHABACK15
const postFlows = await service.listEmailFlows({ store_id: STORE_ID });
const post = postFlows.find((f) =>
  String(f.name).includes("Post-purchase"),
);
if (post) {
  const steps = structuredClone(post.steps);
  const walk = (list) => {
    for (const step of list || []) {
      if (step.type === "email" && String(step.step_id).includes("better")) {
        step.subject_override =
          "Better Together — 15% off with MATCHABACK15";
        step.preview_text_override =
          "Post-purchase thank-you: 15% off your next Matchá with MATCHABACK15.";
        step.name = "Better Together upsell (15%)";
      }
      if (step.true_branch) walk(step.true_branch);
      if (step.false_branch) walk(step.false_branch);
    }
  };
  walk(steps);
  await service.updateEmailFlows({
    id: post.id,
    steps,
    _publish: true,
  });
  console.log("patched post-purchase Better Together → MATCHABACK15 (15%)");
}

await upsertFlow({
  id: "emflow_matcha_browse_abandon",
  name: "Browse abandonment · viewed product",
  description:
    "Light nudge after product view. Stops on cart/checkout/order. No hard sell.",
  trigger_event: "product.viewed",
  trigger_delay_hours: 1,
  reentry_mode: "after_duration",
  reentry_duration: 7,
  reentry_unit: "days",
  tags: ["matcha", "browse"],
  steps: [
    emailStep({
      name: "Browse soft nudge",
      step_id: "email_browse_1",
      template_id: browseTpl.id,
      subject_override: "Still thinking about that Matchá?",
      preview_text_override:
        "The tin you viewed is waiting — no rush, just a gentle nudge.",
      skip_if_event_types_since_start: [
        "order.placed",
        "cart.abandoned",
        "checkout.abandoned",
      ],
      skip_recently_emailed_hours: 24,
    }),
  ],
});

await upsertFlow({
  id: "emflow_matcha_cart_abandon",
  name: "Abandoned cart · recover",
  description:
    "Cart left before checkout. Separate from Abandoned checkout. Stops on order.",
  trigger_event: "cart.abandoned",
  trigger_delay_hours: 1,
  reentry_mode: "after_duration",
  reentry_duration: 7,
  reentry_unit: "days",
  tags: ["matcha", "cart"],
  steps: [
    emailStep({
      name: "Cart soft reminder",
      step_id: "email_acart_1",
      template_id: cartTpl1.id,
      subject_override: "You left matcha in your bag 🍵",
      preview_text_override: "Your cart is saved — finish when you’re ready.",
      skip_if_event_types_since_start: [
        "order.placed",
        "checkout.abandoned",
      ],
    }),
    { type: "delay", unit: "hours", duration: 24, step_id: "delay_acart_2" },
    placedOrderCondition("cond_acart_ordered", [
      emailStep({
        name: "Cart 10% nudge",
        step_id: "email_acart_2",
        template_id: cartTpl2.id,
        subject_override: "10% off to finish your cart — MATCHACART10",
        preview_text_override: "MATCHACART10 waiting at checkout.",
        skip_if_event_types_since_start: [
          "order.placed",
          "checkout.abandoned",
        ],
      }),
    ]),
  ],
});

await upsertFlow({
  id: "emflow_matcha_sunset",
  name: "Sunset · unengaged last chance",
  description:
    "Last-chance for 180d unengaged. Non-responders suppressed after 14d grace.",
  trigger_event: "customer.sunset",
  reentry_mode: "never",
  tags: ["matcha", "sunset"],
  steps: [
    emailStep({
      name: "Sunset ask",
      step_id: "email_sunset_1",
      template_id: sunset1.id,
      subject_override: "Should we keep your spot in the Matchá circle?",
      preview_text_override: "One last note — open to stay, or we’ll pause.",
      skip_if_event_types_since_start: [],
      skip_recently_emailed: false,
    }),
    { type: "delay", unit: "days", duration: 7, step_id: "delay_sunset_2" },
    emailStep({
      name: "Sunset offer",
      step_id: "email_sunset_2",
      template_id: sunset2.id,
      subject_override: "Last invite — 10% with MATCHASUNSET10",
      preview_text_override: "MATCHASUNSET10 before we pause marketing.",
      skip_if_event_types_since_start: ["order.placed"],
      skip_recently_emailed: false,
    }),
  ],
});

await upsertFlow({
  id: "emflow_matcha_review",
  name: "Review request · after delivery",
  description: "Ask for review after delivery. Uses REVIEW10 (NZ$10) in Shopify.",
  trigger_event: "order.delivered",
  trigger_delay_hours: 48,
  reentry_mode: "after_duration",
  reentry_duration: 60,
  reentry_unit: "days",
  tags: ["matcha", "review"],
  steps: [
    emailStep({
      name: "Review ask",
      step_id: "email_review_1",
      template_id: reviewTpl.id,
      subject_override: "How’s your Matchá tasting?",
      preview_text_override: "A quick review — REVIEW10 thanks you.",
      skip_if_event_types_since_start: [],
      skip_recently_emailed_hours: 48,
    }),
  ],
});

await upsertFlow({
  id: "emflow_matcha_replenish",
  name: "Replenishment · ~5 weeks",
  description:
    "Consumable refill reminder ~35 days after order. Stops if they repurchase.",
  trigger_event: "order.placed",
  reentry_mode: "after_duration",
  reentry_duration: 45,
  reentry_unit: "days",
  tags: ["matcha", "replenishment"],
  // Avoid stacking with post-purchase UGC on day 0 — long delay first.
  steps: [
    { type: "delay", unit: "days", duration: 35, step_id: "delay_replenish" },
    placedOrderCondition(
      "cond_replenish_ordered",
      [
        emailStep({
          name: "Refill reminder",
          step_id: "email_replenish_1",
          template_id: replenishTpl.id,
          subject_override: "Time to refill your Mori tin?",
          preview_text_override:
            "About five weeks on — reorder when the whisk goes quiet.",
        }),
      ],
      "Has Placed Another Order?",
    ),
  ],
});

const flows = await service.listEmailFlows({ store_id: STORE_ID });
console.log(
  JSON.stringify(
    {
      ok: true,
      flows: flows
        .filter((f) => f.status === "active")
        .map((f) => ({
          name: f.name,
          trigger: f.trigger_event,
          delay_h: f.trigger_delay_hours,
        })),
    },
    null,
    2,
  ),
);
