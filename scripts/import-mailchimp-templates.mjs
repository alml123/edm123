#!/usr/bin/env node
/**
 * Import Mailchimp user templates into Ermes email_template (inactive).
 *
 * Env:
 *   DATABASE_URL
 *   MAILCHIMP_API_KEY
 *   ERMES_STORE_ID
 *   DRY_RUN=1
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
  for (let attempt = 0; attempt < 8; attempt++) {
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
        `Mailchimp ${res.status} ${url.pathname}: ${body.slice(0, 400)}`,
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
  console.log(`Mailchimp templates → store ${STORE_ID}`);
  const templates = [];
  for await (const row of paginate("/templates", "templates", {
    count: 100,
    type: "user",
  })) {
    templates.push({
      id: String(row.id),
      name: row.name || String(row.id),
      thumbnail: row.thumbnail || null,
    });
  }
  console.log(`Found ${templates.length} user templates`);
  for (const t of templates.slice(0, 30)) {
    console.log(` - ${t.id}  ${t.name}`);
  }
  if (templates.length > 30) console.log(` … +${templates.length - 30} more`);
  if (DRY) {
    console.log("DRY_RUN=1 — stopping before writes");
    return;
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  const summary = [];
  const marker = (id) => `Imported from Mailchimp template ${id}`;

  try {
    for (const t of templates) {
      let html = "";
      try {
        const detail = await mailchimp(`/templates/${t.id}`);
        html = detail.html || "";
      } catch (err) {
        console.log(` skip ${t.id}: ${err.message}`);
        summary.push({
          mailchimpId: t.id,
          name: t.name,
          skipped: true,
          reason: "fetch_failed",
        });
        continue;
      }
      const existing = await client.query(
        `select id from email_template
         where store_id=$1 and deleted_at is null and category=$2
         limit 1`,
        [STORE_ID, `mailchimp_template:${t.id}`],
      );
      const safeHtml =
        html.trim() ||
        `<!DOCTYPE html><html><body><p>${t.name}</p><p>(empty Mailchimp template)</p></body></html>`;
      let tplId = existing.rows[0]?.id;
      if (!tplId) {
        tplId = createId("emtpl");
        await client.query(
          `insert into email_template
             (id, store_id, name, subject, preview_text, html_content, text_content,
              category, variables, is_active, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6,null,$7,'[]'::jsonb,false,now(),now())`,
          [
            tplId,
            STORE_ID,
            t.name.slice(0, 180),
            t.name.slice(0, 180),
            marker(t.id),
            safeHtml,
            `mailchimp_template:${t.id}`,
          ],
        );
      } else {
        await client.query(
          `update email_template
           set name=$1, subject=$2, html_content=$3, updated_at=now()
           where id=$4`,
          [t.name.slice(0, 180), t.name.slice(0, 180), safeHtml, tplId],
        );
      }
      summary.push({
        mailchimpId: t.id,
        name: t.name,
        ermesId: tplId,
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
