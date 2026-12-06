#!/usr/bin/env node
/**
 * Import Klaviyo email templates into Ermes email_template (inactive library rows).
 *
 * Env:
 *   DATABASE_URL
 *   KLAVIYO_PRIVATE_API_KEY
 *   ERMES_STORE_ID            optional, default store_legacy_primary
 *   KLAVIYO_REVISION          optional, default 2024-10-15
 *   DRY_RUN=1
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

async function klaviyo(path, search = {}) {
  const url = new URL(path.startsWith("http") ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(search)) {
    if (v != null) url.searchParams.set(k, String(v));
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Klaviyo-API-Key ${KEY}`,
        Accept: "application/vnd.api+json",
        revision: REVISION,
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
        `Klaviyo ${res.status} ${url.pathname}: ${body.slice(0, 400)}`,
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

async function main() {
  console.log(`Listing Klaviyo templates for store ${STORE_ID}…`);
  const templates = [];
  for await (const row of paginate("/templates", {
    "fields[template]": "name,editor_type,html,text,created,updated",
    "page[size]": "10",
  })) {
    templates.push({
      id: row.id,
      name: row.attributes?.name || row.id,
      editorType: row.attributes?.editor_type || null,
      html: row.attributes?.html || "",
      text: row.attributes?.text || null,
    });
  }
  console.log(`Found ${templates.length} templates`);
  for (const t of templates) {
    console.log(` - ${t.id}  ${t.name}  html=${t.html.length}`);
  }
  if (DRY) {
    console.log("DRY_RUN=1 — stopping before writes");
    return;
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  const summary = [];
  const marker = (id) => `Imported from Klaviyo template ${id}`;

  try {
    for (const t of templates) {
      const existing = await client.query(
        `select id from email_template
         where store_id=$1 and deleted_at is null and category=$2
         limit 1`,
        [STORE_ID, `klaviyo_template:${t.id}`],
      );
      const html =
        t.html.trim() ||
        `<!DOCTYPE html><html><body><p>${t.name}</p><p>(empty Klaviyo template)</p></body></html>`;
      let tplId = existing.rows[0]?.id;
      if (!tplId) {
        tplId = createId("emtpl");
        await client.query(
          `insert into email_template
             (id, store_id, name, subject, preview_text, html_content, text_content,
              category, variables, is_active, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'[]'::jsonb,false,now(),now())`,
          [
            tplId,
            STORE_ID,
            t.name.slice(0, 180),
            t.name.slice(0, 180),
            marker(t.id),
            html,
            t.text,
            `klaviyo_template:${t.id}`,
          ],
        );
      } else {
        await client.query(
          `update email_template
           set name=$1, subject=$2, html_content=$3, text_content=$4, updated_at=now()
           where id=$5`,
          [t.name.slice(0, 180), t.name.slice(0, 180), html, t.text, tplId],
        );
      }
      summary.push({
        klaviyoId: t.id,
        name: t.name,
        ermesId: tplId,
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
