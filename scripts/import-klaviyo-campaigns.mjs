#!/usr/bin/env node
/**
 * Import Klaviyo email campaigns into Ermes as draft campaigns + templates.
 *
 * Env:
 *   DATABASE_URL
 *   KLAVIYO_PRIVATE_API_KEY
 *   ERMES_STORE_ID            optional, default store_legacy_primary
 *   KLAVIYO_REVISION          optional, default 2024-10-15
 *   DRY_RUN=1
 *
 * Safety:
 *   - Always creates Ermes campaigns as status=draft (never auto-send).
 *   - Idempotent via context.klaviyo_campaign_id.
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

async function listCampaigns() {
  const out = [];
  for await (const row of paginate("/campaigns", {
    filter: "equals(messages.channel,'email')",
    "fields[campaign]":
      "name,status,archived,send_time,created_at,scheduled_at,audiences",
  })) {
    out.push({
      id: row.id,
      name: row.attributes?.name || row.id,
      status: row.attributes?.status || null,
      archived: Boolean(row.attributes?.archived),
      sendTime: row.attributes?.send_time || null,
      scheduledAt: row.attributes?.scheduled_at || null,
      audiences: row.attributes?.audiences || null,
    });
  }
  return out;
}

async function fetchCampaignEmail(campaignId) {
  const messages = await klaviyo(`/campaigns/${campaignId}/campaign-messages/`);
  const emailMsg = (messages.data || []).find(
    (m) => (m.attributes?.channel || "email") === "email",
  );
  if (!emailMsg) return null;
  const subject =
    emailMsg.attributes?.content?.subject || emailMsg.attributes?.subject || "";
  const previewText =
    emailMsg.attributes?.content?.preview_text ||
    emailMsg.attributes?.content?.previewText ||
    null;
  let html = "";
  let text = null;
  let templateName = null;
  let templateId = null;
  try {
    const tpl = await klaviyo(`/campaign-messages/${emailMsg.id}/template/`, {
      "fields[template]": "name,html,text",
    });
    templateId = tpl.data?.id || null;
    templateName = tpl.data?.attributes?.name || null;
    html = tpl.data?.attributes?.html || "";
    text = tpl.data?.attributes?.text || null;
  } catch {
    // template may be missing for very old campaigns
  }
  return {
    messageId: emailMsg.id,
    subject: subject || templateName || "Klaviyo campaign",
    previewText,
    html,
    text,
    templateId,
    templateName,
  };
}

async function main() {
  console.log(`Listing Klaviyo email campaigns for store ${STORE_ID}…`);
  const campaigns = await listCampaigns();
  console.log(`Found ${campaigns.length} campaigns`);
  for (const c of campaigns.slice(0, 20)) {
    console.log(
      ` - ${c.id}  [${c.status}${c.archived ? ", archived" : ""}]  ${c.name}`,
    );
  }
  if (campaigns.length > 20) console.log(` … +${campaigns.length - 20} more`);
  if (DRY) {
    console.log("DRY_RUN=1 — stopping before writes");
    return;
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  const summary = [];

  try {
    for (const campaign of campaigns) {
      process.stdout.write(`Importing ${campaign.name}… `);
      const existing = await client.query(
        `select id from email_campaign
         where store_id=$1 and deleted_at is null
           and context->>'klaviyo_campaign_id'=$2
         limit 1`,
        [STORE_ID, campaign.id],
      );
      if (existing.rows[0]) {
        console.log(`skip existing ${existing.rows[0].id}`);
        summary.push({
          klaviyoId: campaign.id,
          name: campaign.name,
          ermesId: existing.rows[0].id,
          skipped: true,
        });
        continue;
      }

      const email = await fetchCampaignEmail(campaign.id);
      if (!email) {
        console.log("no email message — skip");
        summary.push({
          klaviyoId: campaign.id,
          name: campaign.name,
          skipped: true,
          reason: "no_email_message",
        });
        continue;
      }

      const tplId = createId("emtpl");
      const html =
        email.html?.trim() ||
        `<!DOCTYPE html><html><body><p>${email.subject}</p><p>(Klaviyo campaign template HTML unavailable)</p></body></html>`;

      await client.query(
        `insert into email_template
           (id, store_id, name, subject, preview_text, html_content, text_content,
            category, variables, is_active, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,'[]'::jsonb,false,now(),now())`,
        [
          tplId,
          STORE_ID,
          (email.templateName || `${campaign.name} · template`).slice(0, 180),
          email.subject.slice(0, 500),
          email.previewText,
          html,
          email.text,
          `klaviyo_campaign_template:${campaign.id}`,
        ],
      );

      const campaignId = createId("emcamp");
      const context = {
        klaviyo_campaign_id: campaign.id,
        klaviyo_status: campaign.status,
        klaviyo_archived: campaign.archived,
        klaviyo_send_time: campaign.sendTime,
        klaviyo_audiences: campaign.audiences,
        import_source: "klaviyo_campaign_import",
      };

      await client.query(
        `insert into email_campaign
           (id, store_id, name, subject, template_id, subscriber_filter,
            status, scheduled_at, sent_at, recipient_count, sent_count, failed_count,
            context, created_at, updated_at)
         values
           ($1,$2,$3,$4,$5,'{}'::jsonb,'draft',$6,$7,0,0,0,$8::jsonb,now(),now())`,
        [
          campaignId,
          STORE_ID,
          campaign.name.slice(0, 180),
          email.subject.slice(0, 500),
          tplId,
          campaign.scheduledAt,
          campaign.sendTime,
          JSON.stringify(context),
        ],
      );

      console.log(`→ ${campaignId} (tpl ${tplId}, html ${html.length})`);
      summary.push({
        klaviyoId: campaign.id,
        name: campaign.name,
        ermesId: campaignId,
        templateId: tplId,
        klaviyoStatus: campaign.status,
        htmlLen: html.length,
      });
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
