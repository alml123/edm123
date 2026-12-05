#!/usr/bin/env node
/**
 * Import Mailchimp Customer Journeys into Ermes as draft email_flow rows.
 *
 * Env:
 *   DATABASE_URL
 *   MAILCHIMP_API_KEY
 *   ERMES_STORE_ID
 *   DRY_RUN=1
 *
 * Safety:
 *   - Always creates Ermes flows as status=draft (never auto-live).
 *   - Idempotent via tag mailchimp-journey:<id> / description marker.
 *   - Reuses already-imported campaign templates when possible
 *     (category mailchimp_campaign_template:<campaignId>).
 *   - Condition branches linearized; purchase gates become
 *     skip_if_event_types_since_start: ["order.placed"].
 *
 * Trigger mapping:
 *   - signup              → newsletter.subscribed
 *   - abandon_cart_v2     → checkout.abandoned
 *   - product_bought      → order.placed
 *   - time_last_purchase  → customer.inactive (note: inactivity window)
 */
import pg from "pg";
import { randomBytes } from "node:crypto";

const KEY = process.env.MAILCHIMP_API_KEY || "";
const STORE_ID = process.env.ERMES_STORE_ID || "";
const DRY = process.env.DRY_RUN === "1";
const DATABASE_URL = process.env.DATABASE_URL || "";

if (!KEY) {
  console.error("Missing MAILCHIMP_API_KEY");
  process.exit(1);
}
if (!STORE_ID) {
  console.error("Missing ERMES_STORE_ID");
  process.exit(1);
}
if (!DATABASE_URL && !DRY) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const DC = KEY.includes("-") ? KEY.slice(KEY.lastIndexOf("-") + 1) : "";
if (!DC) {
  console.error("MAILCHIMP_API_KEY must end with -<datacenter>");
  process.exit(1);
}
const API = `https://${DC}.api.mailchimp.com/3.0`;

function createId(prefix) {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function delayFromSeconds(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (s === 0) return null;
  if (s % 86400 === 0) return { duration: s / 86400, unit: "days" };
  if (s % 3600 === 0) return { duration: s / 3600, unit: "hours" };
  return { duration: Math.max(1, Math.round(s / 60)), unit: "minutes" };
}

function mapTrigger(triggerType, displaySubtext = "") {
  const t = String(triggerType || "").toLowerCase();
  if (t === "signup") {
    return {
      trigger_event: "newsletter.subscribed",
      message_kind: "marketing",
      note: "Mapped from Mailchimp signup",
    };
  }
  if (t === "abandon_cart_v2" || t === "abandon_cart") {
    return {
      trigger_event: "checkout.abandoned",
      message_kind: "marketing",
      note: "Mapped from Mailchimp abandon_cart_v2 → Ermes checkout.abandoned",
    };
  }
  if (t === "product_bought" || t === "purchase") {
    return {
      trigger_event: "order.placed",
      message_kind: "marketing",
      note: "Mapped from Mailchimp product_bought → Ermes order.placed",
    };
  }
  if (t === "time_last_purchase") {
    return {
      trigger_event: "customer.inactive",
      message_kind: "marketing",
      note: `Mapped from Mailchimp time_last_purchase (${displaySubtext || "inactivity window"}). Review inactivity emitter before publishing.`,
    };
  }
  return {
    trigger_event: "newsletter.subscribed",
    message_kind: "marketing",
    note: `Fallback for Mailchimp trigger_type=${triggerType}`,
  };
}

async function mailchimp(path, search = {}) {
  const url = new URL(path.startsWith("http") ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(search)) {
    if (v != null) url.searchParams.set(k, String(v));
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${KEY}`,
        Accept: "application/json",
      },
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") || 2) * 1000;
      await new Promise((r) => setTimeout(r, Math.max(wait, 1000)));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Mailchimp ${res.status} ${url.pathname}: ${body.slice(0, 500)}`,
      );
    }
    return res.json();
  }
  throw new Error(`Mailchimp rate limited: ${url.pathname}`);
}

async function ensureTemplate(client, email) {
  const campaignId = email?.id;
  if (!campaignId) return null;

  const existing = await client.query(
    `select id, subject, preview_text from email_template
     where store_id=$1 and deleted_at is null
       and category=$2
     limit 1`,
    [STORE_ID, `mailchimp_campaign_template:${campaignId}`],
  );
  if (existing.rows[0]) {
    return {
      id: existing.rows[0].id,
      subject: existing.rows[0].subject,
      previewText: existing.rows[0].preview_text,
      reused: true,
    };
  }

  let html = "";
  let text = null;
  try {
    const content = await mailchimp(`/campaigns/${campaignId}/content`);
    html = content.html || "";
    text = content.plain_text || null;
  } catch {
    // content may be unavailable
  }

  const settings = email.settings || {};
  const subject = String(
    settings.subject_line || settings.title || "Mailchimp email",
  ).slice(0, 500);
  const previewText = settings.preview_text || null;
  const title = String(settings.title || subject).slice(0, 160);
  const safeHtml =
    html.trim() ||
    `<!DOCTYPE html><html><body><p>${subject}</p><p>(Mailchimp journey email HTML unavailable)</p></body></html>`;

  const tplId = createId("emtpl");
  await client.query(
    `insert into email_template
       (id, store_id, name, subject, preview_text, html_content, text_content,
        category, variables, is_active, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,'[]'::jsonb,false,now(),now())`,
    [
      tplId,
      STORE_ID,
      `${title} · journey template`.slice(0, 180),
      subject,
      previewText,
      safeHtml,
      text,
      `mailchimp_campaign_template:${campaignId}`,
    ],
  );
  return { id: tplId, subject, previewText, reused: false };
}

function buildSteps(journeySteps, templatesByCampaign) {
  const steps = [];
  let emails = 0;
  let delays = 0;
  let conditions = 0;
  let pendingPurchaseGate = false;

  for (const step of journeySteps) {
    const type = String(step.step_type || "");

    if (type === "trigger") {
      continue;
    }

    if (type === "delay") {
      const delay = delayFromSeconds(step.delay_time);
      if (delay) {
        steps.push({
          step_id: `delay_${step.id}`,
          type: "delay",
          duration: delay.duration,
          unit: delay.unit,
        });
        delays += 1;
      }
      continue;
    }

    if (type.startsWith("condition")) {
      conditions += 1;
      const sub = String(
        step.display_subtext || step.display_text || "",
      ).toLowerCase();
      // Mailchimp "has purchased" gates mean: only continue if they have NOT purchased.
      if (sub.includes("has purchased") || sub.includes("purchase")) {
        pendingPurchaseGate = true;
      }
      continue;
    }

    if (type === "action-send_email") {
      const email = step.action_details?.email;
      const campaignId = email?.id;
      const tpl = campaignId ? templatesByCampaign.get(campaignId) : null;
      if (!tpl) continue;

      const settings = email.settings || {};
      const emailStep = {
        step_id: `email_${step.id}`,
        type: "email",
        template_id: tpl.id,
        name: settings.title || `Email ${step.id}`,
        subject_override: settings.subject_line || tpl.subject || undefined,
        preview_text_override:
          settings.preview_text || tpl.previewText || undefined,
        sender_name_override: settings.from_name || undefined,
        sender_email_override: settings.reply_to || undefined,
        step_status: "live",
      };

      if (pendingPurchaseGate) {
        emailStep.skip_if_event_types_since_start = ["order.placed"];
        pendingPurchaseGate = false;
      }

      steps.push(emailStep);
      emails += 1;
      continue;
    }
  }

  return { steps, emails, delays, conditions };
}

async function main() {
  console.log(`Mailchimp journeys → store ${STORE_ID}`);
  const journeysPayload = await mailchimp("/customer-journeys/journeys", {
    count: 100,
  });
  const journeys = journeysPayload.journeys || [];
  console.log(`Found ${journeys.length} journeys`);
  for (const j of journeys) {
    console.log(
      ` - ${j.id}\t[${j.status}/${j.recipe_id || "custom"}]\t${j.journey_name}`,
    );
  }

  if (DRY) {
    for (const j of journeys) {
      const stepsPayload = await mailchimp(
        `/customer-journeys/journeys/${j.id}/steps`,
      );
      const steps = stepsPayload.steps || [];
      const trigger = steps.find((s) => s.step_type === "trigger");
      const mapped = mapTrigger(
        trigger?.trigger_type,
        trigger?.display_subtext,
      );
      console.log(
        `   ${j.id} → ${mapped.trigger_event} (${mapped.note}); ${steps.length} steps`,
      );
    }
    console.log("DRY_RUN=1 — stopping before writes");
    return;
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  const summary = [];

  try {
    for (const journey of journeys) {
      const marker = `Imported from Mailchimp journey ${journey.id}`;
      const existing = await client.query(
        `select id from email_flow
         where store_id=$1 and deleted_at is null
           and (
             description = $2
             or coalesce(tags,'[]'::jsonb) ? $3
           )
         limit 1`,
        [STORE_ID, marker, `mailchimp-journey:${journey.id}`],
      );
      if (existing.rows[0]) {
        console.log(
          `Skip existing ${journey.journey_name} → ${existing.rows[0].id}`,
        );
        summary.push({
          id: journey.id,
          name: journey.journey_name,
          skipped: "already_imported",
          ermesId: existing.rows[0].id,
        });
        continue;
      }

      process.stdout.write(`Importing ${journey.journey_name}… `);
      const stepsPayload = await mailchimp(
        `/customer-journeys/journeys/${journey.id}/steps`,
      );
      const journeySteps = stepsPayload.steps || [];
      const triggerStep = journeySteps.find((s) => s.step_type === "trigger");
      const trigger = mapTrigger(
        triggerStep?.trigger_type,
        triggerStep?.display_subtext,
      );

      const templatesByCampaign = new Map();
      for (const step of journeySteps) {
        if (step.step_type !== "action-send_email") continue;
        const email = step.action_details?.email;
        if (!email?.id || templatesByCampaign.has(email.id)) continue;
        const tpl = await ensureTemplate(client, email);
        if (tpl) templatesByCampaign.set(email.id, tpl);
      }

      const built = buildSteps(journeySteps, templatesByCampaign);
      let { steps } = built;
      if (journey.journey_wide_exit_condition === "completes_checkout") {
        steps = steps.map((s) =>
          s.type === "email"
            ? {
                ...s,
                skip_if_event_types_since_start: Array.from(
                  new Set([
                    ...(s.skip_if_event_types_since_start || []),
                    "order.placed",
                  ]),
                ),
              }
            : s,
        );
      }

      if (steps.length === 0) {
        steps.push({
          step_id: `delay_placeholder_${journey.id}`,
          type: "delay",
          duration: 1,
          unit: "hours",
        });
      }

      const reentry = journey.can_contacts_reenter
        ? {
            mode: "after_duration",
            duration: 7,
            unit: "days",
          }
        : { mode: "never" };

      const notes = [
        marker,
        `Mailchimp status was ${journey.status}`,
        trigger.note,
        journey.recipe_id ? `recipe ${journey.recipe_id}` : null,
        journey.journey_wide_exit_condition
          ? `exit=${journey.journey_wide_exit_condition}`
          : null,
        built.conditions
          ? `Linearized ${built.conditions} condition step(s); purchase gates → skip_if order.placed`
          : null,
      ]
        .filter(Boolean)
        .join(". ");

      const tags = [
        "mailchimp-import",
        `mailchimp-journey:${journey.id}`,
        `mailchimp-trigger:${triggerStep?.trigger_type || "unknown"}`,
      ];

      const flowId = createId("emflow");
      await client.query(
        `insert into email_flow
           (id, store_id, name, description, message_kind, trigger_event,
            trigger_conditions, steps, tags, status, reentry_mode,
            reentry_duration, reentry_unit, trigger_delay_hours,
            created_at, updated_at)
         values
           ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,'draft',$10,$11,$12,$13,now(),now())`,
        [
          flowId,
          STORE_ID,
          String(journey.journey_name || `Journey ${journey.id}`).slice(0, 180),
          notes.slice(0, 2000),
          trigger.message_kind,
          trigger.trigger_event,
          JSON.stringify([]),
          JSON.stringify(steps),
          JSON.stringify(tags),
          reentry.mode,
          reentry.duration ?? null,
          reentry.unit ?? null,
          trigger.trigger_event.includes("abandoned") ? 1 : 0,
        ],
      );

      summary.push({
        id: journey.id,
        name: journey.journey_name,
        ermesId: flowId,
        trigger: trigger.trigger_event,
        emails: built.emails,
        delays: built.delays,
        conditions: built.conditions,
        templates: templatesByCampaign.size,
      });
      console.log(
        `→ ${flowId} (${built.emails} emails, ${built.delays} delays, trigger ${trigger.trigger_event})`,
      );
    }
  } finally {
    await client.end();
  }

  console.log("\nDone:");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
