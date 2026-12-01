#!/usr/bin/env node
/**
 * One-shot: import Klaviyo Lists into Ermes email_list + email_list_member.
 *
 * Env:
 *   DATABASE_URL
 *   KLAVIYO_PRIVATE_API_KEY
 *   ERMES_STORE_ID            optional, default store_legacy_primary
 *   KLAVIYO_REVISION          optional, default 2024-10-15
 *   DRY_RUN=1                 list lists only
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

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

async function klaviyo(path, search = {}) {
  const url = new URL(path.startsWith("http") ? path : `${API}${path}`);
  for (const [k, v] of Object.entries(search)) {
    if (v != null) url.searchParams.set(k, String(v));
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Klaviyo-API-Key ${KEY}`,
        Accept: "application/vnd.api+json",
        revision: REVISION,
      },
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") || 2) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Klaviyo ${res.status} ${url.pathname}: ${body.slice(0, 400)}`);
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

async function listLists() {
  const out = [];
  for await (const row of paginate("/lists", {
    "fields[list]": "name,profile_count",
    "page[size]": "10",
  })) {
    out.push({
      id: row.id,
      name: row.attributes?.name || row.id,
      profileCount: row.attributes?.profile_count ?? null,
    });
  }
  return out;
}

async function listListEmails(listId) {
  const emails = [];
  for await (const row of paginate(`/lists/${listId}/profiles/`, {
    "page[size]": "100",
    "additional-fields[profile]": "subscriptions",
    "fields[profile]": "email,first_name,last_name,subscriptions",
  })) {
    const email = normalizeEmail(row.attributes?.email);
    if (!email || !email.includes("@")) continue;
    const consent =
      row.attributes?.subscriptions?.email?.marketing?.consent || null;
    emails.push({
      email,
      firstName: row.attributes?.first_name || null,
      lastName: row.attributes?.last_name || null,
      subscribed: consent === "SUBSCRIBED",
    });
  }
  return emails;
}

async function main() {
  console.log(`Listing Klaviyo lists (revision ${REVISION})…`);
  const lists = await listLists();
  console.log(`Found ${lists.length} lists`);
  for (const list of lists) {
    console.log(
      ` - ${list.id}  ${list.name}${list.profileCount != null ? ` (${list.profileCount})` : ""}`,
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
      const members = await listListEmails(list.id);
      console.log(`${members.length} profiles`);

      const existing = await client.query(
        `select id from email_list
         where store_id=$1 and deleted_at is null
           and description = $2
         limit 1`,
        [STORE_ID, `Imported from Klaviyo list ${list.id}`],
      );
      let listId = existing.rows[0]?.id;
      if (!listId) {
        listId = createId("emlist");
        await client.query(
          `insert into email_list
             (id, store_id, name, description, status, member_count, created_at, updated_at)
           values ($1,$2,$3,$4,'active',0,now(),now())`,
          [
            listId,
            STORE_ID,
            list.name,
            `Imported from Klaviyo list ${list.id}`,
          ],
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
             values ($1,$2,$3,$4,$5,'{}'::jsonb,true,'klaviyo_list_import',now(),now(),now())`,
            [
              id,
              STORE_ID,
              member.email,
              member.firstName,
              member.lastName,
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
        klaviyoId: list.id,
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
