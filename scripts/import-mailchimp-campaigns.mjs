#!/usr/bin/env node
/**
 * Import Mailchimp campaigns into Ermes as draft campaigns + templates.
 *
 * Env:
 *   DATABASE_URL
 *   MAILCHIMP_API_KEY
 *   ERMES_STORE_ID
 *   DRY_RUN=1
 *
 * Safety: always status=draft; idempotent via context.mailchimp_campaign_id.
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

async function* paginate(path, collectionKey, search = {}) {
  let offset = 0;
  const count = Number(search.count || 100);
  for (;;) {
    const data = await mailchimp(path, { ...search, count, offset });
    const rows = data[collectionKey] || [];
    for (const row of rows) yield row;
    offset += rows.length;
    const total = Number(data.total_items ?? offset);
    if (rows.length === 0 || offset >= total) break;
  }
}

async function main() {
  console.log(`Mailchimp campaigns → store ${STORE_ID}`);
  const campaigns = [];
  for await (const row of paginate("/campaigns", "campaigns", {
    count: 100,
    fields:
      "campaigns.id,campaigns.web_id,campaigns.type,campaigns.create_time,campaigns.status,campaigns.emails_sent,campaigns.send_time,campaigns.settings.subject_line,campaigns.settings.title,campaigns.settings.preview_text,total_items",
  })) {
    campaigns.push({
      id: row.id,
      type: row.type,
      status: row.status,
      createTime: row.create_time || null,
      sendTime: row.send_time || null,
      subject: row.settings?.subject_line || "",
      title: row.settings?.title || row.settings?.subject_line || row.id,
      previewText: row.settings?.preview_text || null,
    });
  }
  console.log(`Found ${campaigns.length} campaigns`);
  for (const c of campaigns.slice(0, 20)) {
    console.log(` - ${c.id}  [${c.status}/${c.type}]  ${c.title}`);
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
      process.stdout.write(`Importing ${campaign.title}… `);
      const existing = await client.query(
        `select id from email_campaign
         where store_id=$1 and deleted_at is null
           and context->>'mailchimp_campaign_id'=$2
         limit 1`,
        [STORE_ID, campaign.id],
      );
      if (existing.rows[0]) {
        console.log(`skip existing ${existing.rows[0].id}`);
        summary.push({
          mailchimpId: campaign.id,
          name: campaign.title,
          ermesId: existing.rows[0].id,
          skipped: true,
        });
        continue;
      }

      let html = "";
      let text = null;
      try {
        const content = await mailchimp(`/campaigns/${campaign.id}/content`);
        html = content.html || "";
        text = content.plain_text || null;
      } catch {
        // older / rss campaigns may lack content
      }

      const subject = (
        campaign.subject ||
        campaign.title ||
        "Mailchimp campaign"
      ).slice(0, 500);
      const safeHtml =
        html.trim() ||
        `<!DOCTYPE html><html><body><p>${subject}</p><p>(Mailchimp campaign HTML unavailable)</p></body></html>`;

      const tplId = createId("emtpl");
      await client.query(
        `insert into email_template
           (id, store_id, name, subject, preview_text, html_content, text_content,
            category, variables, is_active, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,'[]'::jsonb,false,now(),now())`,
        [
          tplId,
          STORE_ID,
          `${campaign.title} · template`.slice(0, 180),
          subject,
          campaign.previewText,
          safeHtml,
          text,
          `mailchimp_campaign_template:${campaign.id}`,
        ],
      );

      const campaignId = createId("emcamp");
      const context = {
        mailchimp_campaign_id: campaign.id,
        mailchimp_status: campaign.status,
        mailchimp_type: campaign.type,
        mailchimp_send_time: campaign.sendTime,
        import_source: "mailchimp_campaign_import",
      };

      await client.query(
        `insert into email_campaign
           (id, store_id, name, subject, template_id, subscriber_filter,
            status, scheduled_at, sent_at, recipient_count, sent_count, failed_count,
            context, created_at, updated_at)
         values
           ($1,$2,$3,$4,$5,'{}'::jsonb,'draft',null,$6,0,0,0,$7::jsonb,now(),now())`,
        [
          campaignId,
          STORE_ID,
          campaign.title.slice(0, 180),
          subject,
          tplId,
          campaign.sendTime,
          JSON.stringify(context),
        ],
      );

      console.log(`→ ${campaignId} (tpl ${tplId}, html ${safeHtml.length})`);
      summary.push({
        mailchimpId: campaign.id,
        name: campaign.title,
        ermesId: campaignId,
        templateId: tplId,
        mailchimpStatus: campaign.status,
        htmlLen: safeHtml.length,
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
