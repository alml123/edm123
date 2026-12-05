#!/usr/bin/env node
/**
 * Import all Klaviyo Flows into Ermes as draft email_flow + email_template rows.
 *
 * Env:
 *   DATABASE_URL
 *   KLAVIYO_PRIVATE_API_KEY
 *   ERMES_STORE_ID            optional, default store_legacy_primary
 *   KLAVIYO_REVISION          optional, default 2024-10-15
 *   DRY_RUN=1                 list flows / mapping only
 *
 * Safety:
 *   - Always creates Ermes flows as status=draft (never auto-live).
 *   - Idempotent via description marker / tag klaviyo-flow:<id>.
 *   - SEND_SMS skipped; MULTI_BRANCH_SPLIT linearized (API often omits branch filters).
 *
 * Trigger mapping:
 *   - Added to List (list)     → newsletter.subscribed
 *   - Added to List (segment)  → newsletter.subscribed + has_tag klaviyo:<segmentId>
 *   - Viewed Product           → product.viewed (stored; not yet emitted by Shopify connector)
 *   - Added to Cart            → cart.abandoned
 *   - Placed Order             → order.placed
 */
import pg from "pg";
import { randomBytes } from "node:crypto";

const API = "https://a.klaviyo.com/api";
const REVISION = process.env.KLAVIYO_REVISION || "2024-10-15";
const KEY = process.env.KLAVIYO_PRIVATE_API_KEY || "";
const STORE_ID = process.env.ERMES_STORE_ID || "store_legacy_primary";
const DRY = process.env.DRY_RUN === "1";
const DATABASE_URL = process.env.DATABASE_URL || "";

if (!KEY) {
  console.error("Missing KLAVIYO_PRIVATE_API_KEY");
  process.exit(1);
}
if (!DATABASE_URL && !DRY) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

function createId(prefix) {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function klaviyo(path, search = {}) {
  const url = new URL(path.startsWith("http") ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(search)) {
    if (v != null) url.searchParams.set(k, String(v));
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Klaviyo-API-Key ${KEY}`,
        Accept: "application/vnd.api+json",
        revision: REVISION,
      },
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") || 2) * 1000;
      await sleep(Math.max(wait, 1000));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Klaviyo ${res.status} ${url.pathname}: ${body.slice(0, 500)}`,
      );
    }
    return res.json();
  }
  throw new Error(`Klaviyo rate limited: ${url.pathname}`);
}

async function* paginate(path, search = {}) {
  let next = null;
  let first = true;
  while (first || next) {
    const data = first ? await klaviyo(path, search) : await klaviyo(next);
    first = false;
    for (const row of data.data || []) yield row;
    next = data.links?.next || null;
  }
}

function delayFromSeconds(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (s === 0) return null;
  if (s % 86400 === 0) return { duration: s / 86400, unit: "days" };
  if (s % 3600 === 0) return { duration: s / 3600, unit: "hours" };
  return { duration: Math.max(1, Math.round(s / 60)), unit: "minutes" };
}

function mapMetricToTrigger(metricName) {
  const name = String(metricName || "").toLowerCase();
  if (name === "viewed product") {
    return {
      trigger_event: "product.viewed",
      message_kind: "marketing",
      note: "Klaviyo metric Viewed Product (not yet emitted by Shopify connector)",
    };
  }
  if (name === "added to cart") {
    return {
      trigger_event: "cart.abandoned",
      message_kind: "marketing",
      note: "Mapped from Klaviyo Added to Cart → Ermes cart.abandoned",
    };
  }
  if (name === "placed order") {
    return {
      trigger_event: "order.placed",
      message_kind: "marketing",
      note: "Mapped from Klaviyo Placed Order",
    };
  }
  return {
    trigger_event: "newsletter.subscribed",
    message_kind: "marketing",
    note: `Unmapped Klaviyo metric "${metricName}" — defaulted to newsletter.subscribed`,
  };
}

async function buildTriggerIndex() {
  const flowTrigger = new Map(); // flowId → { kind, id, name, ... }

  const metrics = [];
  for await (const m of paginate("/metrics/", { "fields[metric]": "name" })) {
    metrics.push(m);
  }
  for (const m of metrics) {
    const data = await klaviyo(`/metrics/${m.id}/flow-triggers`, {
      "fields[flow]": "name,status,trigger_type",
    });
    for (const f of data.data || []) {
      flowTrigger.set(f.id, {
        kind: "metric",
        metricId: m.id,
        metricName: m.attributes?.name || m.id,
      });
    }
  }

  const lists = [];
  for await (const l of paginate("/lists/", {
    "fields[list]": "name",
    "page[size]": "10",
  })) {
    lists.push(l);
  }
  for (const l of lists) {
    const data = await klaviyo(`/lists/${l.id}/flow-triggers`, {
      "fields[flow]": "name,status,trigger_type",
    });
    for (const f of data.data || []) {
      flowTrigger.set(f.id, {
        kind: "list",
        listId: l.id,
        listName: l.attributes?.name || l.id,
      });
    }
  }

  const segments = [];
  for await (const s of paginate("/segments/", {
    "fields[segment]": "name",
    "page[size]": "10",
  })) {
    segments.push(s);
  }
  for (const s of segments) {
    try {
      const data = await klaviyo(`/segments/${s.id}/flow-triggers`, {
        "fields[flow]": "name,status,trigger_type",
      });
      for (const f of data.data || []) {
        flowTrigger.set(f.id, {
          kind: "segment",
          segmentId: s.id,
          segmentName: s.attributes?.name || s.id,
        });
      }
    } catch {
      // some accounts 404 on segment flow-triggers
    }
  }

  return flowTrigger;
}

function resolveErmesTrigger(flow, triggerInfo) {
  if (triggerInfo?.kind === "metric") {
    return {
      ...mapMetricToTrigger(triggerInfo.metricName),
      trigger_conditions: [],
      source: triggerInfo,
    };
  }
  if (triggerInfo?.kind === "list") {
    return {
      trigger_event: "newsletter.subscribed",
      message_kind: "marketing",
      trigger_conditions: [],
      note: `Klaviyo list trigger: ${triggerInfo.listName} (${triggerInfo.listId})`,
      source: triggerInfo,
    };
  }
  if (triggerInfo?.kind === "segment") {
    return {
      trigger_event: "newsletter.subscribed",
      message_kind: "marketing",
      trigger_conditions: {
        match: "all",
        conditions: [
          {
            field: "tags",
            operator: "has_tag",
            value: `klaviyo:${triggerInfo.segmentId}`,
          },
        ],
      },
      note: `Klaviyo segment trigger: ${triggerInfo.segmentName} (${triggerInfo.segmentId}) via tag klaviyo:${triggerInfo.segmentId}`,
      source: triggerInfo,
    };
  }
  // Fallback by trigger_type / name heuristics
  const name = String(flow.name || "").toLowerCase();
  if (name.includes("abandon") && name.includes("cart")) {
    return {
      trigger_event: "cart.abandoned",
      message_kind: "marketing",
      trigger_conditions: [],
      note: "Heuristic: abandoned cart",
      source: null,
    };
  }
  if (name.includes("browse")) {
    return {
      trigger_event: "product.viewed",
      message_kind: "marketing",
      trigger_conditions: [],
      note: "Heuristic: browse abandonment",
      source: null,
    };
  }
  if (
    name.includes("winback") ||
    name.includes("win-back") ||
    name.includes("replenish") ||
    name.includes("post-purchase") ||
    name.includes("bounce back")
  ) {
    return {
      trigger_event: "order.placed",
      message_kind: "marketing",
      trigger_conditions: [],
      note: "Heuristic: post-purchase / winback",
      source: null,
    };
  }
  return {
    trigger_event: "newsletter.subscribed",
    message_kind: "marketing",
    trigger_conditions: [],
    note: `Fallback for Klaviyo trigger_type=${flow.trigger_type}`,
    source: null,
  };
}

async function fetchFlowActions(flowId) {
  const actions = [];
  for await (const row of paginate(`/flows/${flowId}/flow-actions/`, {
    "page[size]": "50",
    sort: "created",
  })) {
    actions.push(row);
  }
  return actions;
}

async function fetchEmailForAction(actionId) {
  const messages = await klaviyo(
    `https://a.klaviyo.com/api/flow-actions/${actionId}/flow-messages/`,
  );
  const msg =
    (messages.data || []).find(
      (m) => String(m.attributes?.channel || "").toLowerCase() === "email",
    ) || (messages.data || [])[0];
  if (!msg) return null;

  let html = "";
  let text = "";
  let templateId = null;
  let templateName = null;
  try {
    const tpl = await klaviyo(
      `https://a.klaviyo.com/api/flow-messages/${msg.id}/template/`,
    );
    html = String(tpl.data?.attributes?.html || "");
    text = String(tpl.data?.attributes?.text || "");
    templateId = tpl.data?.id || null;
    templateName = tpl.data?.attributes?.name || null;
  } catch {
    // template may be missing
  }

  const content = msg.attributes?.content || {};
  return {
    messageId: msg.id,
    name: msg.attributes?.name || "Email",
    subject: content.subject || msg.attributes?.name || "Email",
    previewText: content.preview_text || null,
    fromEmail: content.from_email || null,
    fromLabel: content.from_label || null,
    html,
    text,
    klaviyoTemplateId: templateId,
    klaviyoTemplateName: templateName,
  };
}

async function main() {
  console.log(`Listing Klaviyo flows (revision ${REVISION})…`);
  const flows = [];
  for await (const row of paginate("/flows/", {
    "page[size]": "50",
    "fields[flow]": "name,status,trigger_type,created,updated,archived",
  })) {
    flows.push({
      id: row.id,
      name: row.attributes?.name || row.id,
      status: row.attributes?.status || "draft",
      trigger_type: row.attributes?.trigger_type || "Unconfigured",
      archived: Boolean(row.attributes?.archived),
      created: row.attributes?.created,
      updated: row.attributes?.updated,
    });
  }
  console.log(`Found ${flows.length} flows`);
  for (const f of flows) {
    console.log(
      ` - ${f.status}\t${f.trigger_type}\t${f.id}\t${f.name}${f.archived ? " [archived]" : ""}`,
    );
  }

  console.log("\nBuilding trigger index (metrics / lists / segments)…");
  const triggerIndex = await buildTriggerIndex();
  for (const f of flows) {
    const info = triggerIndex.get(f.id);
    const mapped = resolveErmesTrigger(f, info);
    console.log(
      `   ${f.id} → ${mapped.trigger_event}` +
        (mapped.trigger_conditions?.conditions
          ? ` + ${mapped.trigger_conditions.conditions.length} condition(s)`
          : "") +
        ` (${mapped.note})`,
    );
  }

  if (DRY) {
    console.log("DRY_RUN=1 — stopping before writes");
    return;
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  const summary = [];

  try {
    for (const flow of flows) {
      if (flow.archived) {
        summary.push({ id: flow.id, name: flow.name, skipped: "archived" });
        continue;
      }

      const marker = `Imported from Klaviyo flow ${flow.id}`;
      const existing = await client.query(
        `select id from email_flow
         where store_id=$1 and deleted_at is null
           and (
             description = $2
             or coalesce(tags,'[]'::jsonb) ? $3
           )
         limit 1`,
        [STORE_ID, marker, `klaviyo-flow:${flow.id}`],
      );
      if (existing.rows[0]) {
        summary.push({
          id: flow.id,
          name: flow.name,
          skipped: "already_imported",
          ermesId: existing.rows[0].id,
        });
        console.log(`Skip existing ${flow.name} → ${existing.rows[0].id}`);
        continue;
      }

      process.stdout.write(`Importing ${flow.name}… `);
      const actions = await fetchFlowActions(flow.id);
      const trigger = resolveErmesTrigger(flow, triggerIndex.get(flow.id));
      const steps = [];
      const templateIds = [];
      let emails = 0;
      let delays = 0;
      let skippedSms = 0;
      let skippedSplits = 0;

      for (const action of actions) {
        const type = action.attributes?.action_type;
        const actionStatus = action.attributes?.status;

        if (type === "TIME_DELAY") {
          const delay = delayFromSeconds(
            action.attributes?.settings?.delay_seconds,
          );
          if (delay) {
            steps.push({
              step_id: `delay_${action.id}`,
              type: "delay",
              duration: delay.duration,
              unit: delay.unit,
            });
            delays += 1;
          }
          continue;
        }

        if (type === "SEND_SMS") {
          skippedSms += 1;
          continue;
        }

        if (type === "MULTI_BRANCH_SPLIT" || type === "BOOLEAN_BRANCH") {
          skippedSplits += 1;
          // Branch filters are often empty via API; continue linearizing following actions.
          continue;
        }

        if (type !== "SEND_EMAIL") {
          continue;
        }

        const email = await fetchEmailForAction(action.id);
        if (!email) continue;

        const tplId = createId("emtpl");
        const html =
          email.html?.trim() ||
          `<!DOCTYPE html><html><body><p>${email.subject}</p><p>(Klaviyo template HTML unavailable for message ${email.messageId})</p></body></html>`;

        await client.query(
          `insert into email_template
             (id, store_id, name, subject, preview_text, html_content, text_content,
              category, variables, is_active, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6,$7,'klaviyo_import','[]'::jsonb,false,now(),now())`,
          [
            tplId,
            STORE_ID,
            email.klaviyoTemplateName ||
              `${flow.name} · ${email.name}`.slice(0, 180),
            email.subject,
            email.previewText,
            html,
            email.text || null,
          ],
        );
        templateIds.push(tplId);

        steps.push({
          step_id: `email_${action.id}`,
          type: "email",
          template_id: tplId,
          name: email.name,
          subject_override: email.subject,
          preview_text_override: email.previewText || undefined,
          sender_name_override: email.fromLabel || undefined,
          sender_email_override: email.fromEmail || undefined,
          // Keep steps live inside a draft flow; the flow itself stays draft.
          step_status: actionStatus === "draft" ? "disabled" : "live",
        });
        emails += 1;
      }

      if (steps.length === 0) {
        // Ensure editor has something to open
        steps.push({
          step_id: `delay_placeholder_${flow.id}`,
          type: "delay",
          duration: 1,
          unit: "hours",
        });
      }

      const flowId = createId("emflow");
      const notes = [
        marker,
        `Klaviyo status was ${flow.status}`,
        trigger.note,
        skippedSms ? `Skipped ${skippedSms} SMS action(s)` : null,
        skippedSplits
          ? `Linearized ${skippedSplits} branch split(s); review conditions in the editor`
          : null,
      ]
        .filter(Boolean)
        .join(". ");

      const tags = [
        "klaviyo-import",
        `klaviyo-flow:${flow.id}`,
        `klaviyo-trigger:${flow.trigger_type}`.replace(/\s+/g, "-"),
      ];

      await client.query(
        `insert into email_flow
           (id, store_id, name, description, message_kind, trigger_event,
            trigger_conditions, steps, tags, status, reentry_mode,
            trigger_delay_hours, created_at, updated_at)
         values
           ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,'draft','never',0,now(),now())`,
        [
          flowId,
          STORE_ID,
          flow.name,
          notes.slice(0, 2000),
          trigger.message_kind,
          trigger.trigger_event,
          JSON.stringify(trigger.trigger_conditions || []),
          JSON.stringify(steps),
          JSON.stringify(tags),
        ],
      );

      summary.push({
        id: flow.id,
        name: flow.name,
        ermesId: flowId,
        trigger: trigger.trigger_event,
        emails,
        delays,
        templates: templateIds.length,
        skippedSms,
        skippedSplits,
      });
      console.log(
        `→ ${flowId} (${emails} emails, ${delays} delays, trigger ${trigger.trigger_event})`,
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
