#!/usr/bin/env node
/**
 * Import Mailchimp audiences (lists) + members into Ermes email_list / subscribers.
 *
 * Env:
 *   DATABASE_URL
 *   MAILCHIMP_API_KEY          key ends with -<dc>, e.g. …-us21
 *   ERMES_STORE_ID             required for multi-store (Matchá)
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
  console.error("MAILCHIMP_API_KEY must end with -<datacenter> (e.g. -us21)");
  process.exit(1);
}
const API = `https://${DC}.api.mailchimp.com/3.0`;

function createId(prefix) {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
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
  const count = Number(search.count || 1000);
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
  console.log(`Mailchimp lists → store ${STORE_ID} (dc=${DC})`);
  const lists = [];
  for await (const row of paginate("/lists", "lists", {
    count: 100,
    fields: "lists.id,lists.name,lists.stats.member_count,total_items",
  })) {
    lists.push({
      id: row.id,
      name: row.name || row.id,
      memberCount: row.stats?.member_count ?? null,
    });
  }
  console.log(`Found ${lists.length} lists`);
  for (const list of lists) {
    console.log(
      ` - ${list.id}  ${list.name}${list.memberCount != null ? ` (${list.memberCount})` : ""}`,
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
    for (const list of lists) {
      process.stdout.write(`Fetching members: ${list.name}… `);
      const members = [];
      for await (const row of paginate(`/lists/${list.id}/members`, "members", {
        count: 1000,
        fields:
          "members.email_address,members.status,members.merge_fields,members.timestamp_opt,total_items",
      })) {
        const email = normalizeEmail(row.email_address);
        if (!email || !email.includes("@")) continue;
        members.push({
          email,
          firstName: row.merge_fields?.FNAME || null,
          lastName: row.merge_fields?.LNAME || null,
          subscribed: row.status === "subscribed",
          status: row.status,
          optedAt: row.timestamp_opt || null,
        });
      }
      console.log(`${members.length} members`);

      const marker = `Imported from Mailchimp list ${list.id}`;
      const existing = await client.query(
        `select id from email_list
         where store_id=$1 and deleted_at is null and description=$2
         limit 1`,
        [STORE_ID, marker],
      );
      let listId = existing.rows[0]?.id;
      if (!listId) {
        listId = createId("emlist");
        await client.query(
          `insert into email_list
             (id, store_id, name, description, status, member_count, created_at, updated_at)
           values ($1,$2,$3,$4,'active',0,now(),now())`,
          [listId, STORE_ID, list.name, marker],
        );
      } else {
        await client.query(
          `update email_list set name=$1, updated_at=now() where id=$2`,
          [list.name, listId],
        );
      }

      let added = 0;
      let created = 0;
      let skippedUnsub = 0;

      for (const member of members) {
        let subscriber = await client.query(
          `select id from email_subscriber
           where store_id=$1 and lower(email)=lower($2) and deleted_at is null
           limit 1`,
          [STORE_ID, member.email],
        );
        if (!subscriber.rows[0]) {
          if (!member.subscribed) {
            skippedUnsub += 1;
            continue;
          }
          const id = createId("emsub");
          await client.query(
            `insert into email_subscriber
               (id, store_id, email, first_name, last_name, properties,
                subscribed, subscription_source, subscribed_at, created_at, updated_at)
             values ($1,$2,$3,$4,$5,$6::jsonb,true,'mailchimp_list_import',COALESCE($7::timestamptz, now()),now(),now())`,
            [
              id,
              STORE_ID,
              member.email,
              member.firstName,
              member.lastName,
              JSON.stringify({
                mailchimp_status: member.status,
                mailchimp_list_id: list.id,
              }),
              member.optedAt,
            ],
          );
          created += 1;
          subscriber = { rows: [{ id }] };
        }

        const inserted = await client.query(
          `insert into email_list_member (list_id, subscriber_id, email)
           values ($1,$2,$3)
           on conflict (list_id, subscriber_id) do nothing
           returning id`,
          [listId, subscriber.rows[0].id, member.email],
        );
        if (inserted.rowCount) added += 1;
      }

      const count = await client.query(
        `select count(*)::int as n from email_list_member where list_id=$1`,
        [listId],
      );
      await client.query(
        `update email_list set member_count=$1, updated_at=now() where id=$2`,
        [count.rows[0].n, listId],
      );

      summary.push({
        name: list.name,
        mailchimpId: list.id,
        ermesId: listId,
        profiles: members.length,
        added,
        created,
        skippedUnsub,
        members: count.rows[0].n,
      });
      console.log(
        `  → Ermes ${listId}: ${count.rows[0].n} members (added ${added}, created ${created}, skipped unsubscribed missing ${skippedUnsub})`,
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
