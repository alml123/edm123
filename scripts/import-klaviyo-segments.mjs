#!/usr/bin/env node
/**
 * One-shot: import Klaviyo segments into Ermes as tag-backed segments.
 *
 * Env:
 *   DATABASE_URL              Postgres URL
 *   KLAVIYO_PRIVATE_API_KEY   Klaviyo private key (pk_…)
 *   ERMES_STORE_ID            optional, default store_legacy_primary
 *   KLAVIYO_REVISION          optional, default 2024-10-15
 *   DRY_RUN=1                 list segments only, no writes
 *
 * Strategy:
 *   - For each Klaviyo segment, tag matching Ermes subscribers with
 *     `klaviyo:<segmentId>` and create an Ermes segment rule
 *     { field: "tags", operator: "contains", value: that tag }.
 *   - Missing emails are inserted as subscribers when Klaviyo marketing
 *     consent is SUBSCRIBED; otherwise skipped for membership.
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

function tagFor(segmentId) {
  return `klaviyo:${segmentId}`;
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
    const data = first
      ? await klaviyo(path, search)
      : await klaviyo(next);
    first = false;
    for (const row of data.data || []) yield row;
    next = data.links?.next || null;
  }
}

async function listSegments() {
  const out = [];
  for await (const row of paginate("/segments", {
    "fields[segment]": "name,is_active",
    "page[size]": "50",
  })) {
    out.push({
      id: row.id,
      name: row.attributes?.name || row.id,
      active: row.attributes?.is_active !== false,
    });
  }
  return out;
}

async function listSegmentEmails(segmentId) {
  const emails = [];
  for await (const row of paginate(`/segments/${segmentId}/profiles/`, {
    "page[size]": "100",
    "additional-fields[profile]": "subscriptions",
    "fields[profile]":
      "email,first_name,last_name,subscriptions",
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
  console.log(`Listing Klaviyo segments (revision ${REVISION})…`);
  const segments = await listSegments();
  console.log(`Found ${segments.length} segments`);
  for (const s of segments) {
    console.log(` - ${s.active ? "active" : "inactive"} ${s.id}  ${s.name}`);
  }
  if (DRY) {
    console.log("DRY_RUN=1 — stopping before writes");
    return;
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();

  const summary = [];
  try {
    for (const segment of segments) {
      if (!segment.active) {
        summary.push({ name: segment.name, skipped: "inactive" });
        continue;
      }
      process.stdout.write(`Fetching members: ${segment.name}… `);
      const members = await listSegmentEmails(segment.id);
      console.log(`${members.length} profiles`);

      const tag = tagFor(segment.id);
      let tagged = 0;
      let created = 0;
      let missingUnsub = 0;

      for (const member of members) {
        const existing = await client.query(
          `select id, properties, subscribed from email_subscriber
           where store_id=$1 and lower(email)=lower($2) and deleted_at is null
           limit 1`,
          [STORE_ID, member.email],
        );
        if (existing.rows[0]) {
          const row = existing.rows[0];
          const props =
            row.properties && typeof row.properties === "object"
              ? { ...row.properties }
              : {};
          const tags = Array.isArray(props.tags)
            ? [...props.tags]
            : [];
          if (!tags.includes(tag)) {
            tags.push(tag);
            props.tags = tags;
            await client.query(
              `update email_subscriber
               set properties=$1::jsonb, updated_at=now()
               where id=$2`,
              [JSON.stringify(props), row.id],
            );
            tagged += 1;
          }
          continue;
        }

        if (!member.subscribed) {
          missingUnsub += 1;
          continue;
        }

        const id = createId("emsub");
        await client.query(
          `insert into email_subscriber
             (id, store_id, email, first_name, last_name, properties,
              subscribed, subscription_source, subscribed_at, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6::jsonb,true,'klaviyo_segment_import',now(),now(),now())`,
          [
            id,
            STORE_ID,
            member.email,
            member.firstName,
            member.lastName,
            JSON.stringify({ tags: [tag], klaviyo_segment_ids: [segment.id] }),
          ],
        );
        created += 1;
        tagged += 1;
      }

      const existingSeg = await client.query(
        `select id from email_segment
         where store_id=$1 and deleted_at is null
           and rules->'conditions' @> $2::jsonb
         limit 1`,
        [
          STORE_ID,
          JSON.stringify([{ field: "tags", operator: "contains", value: tag }]),
        ],
      );

      let segmentId = existingSeg.rows[0]?.id;
      if (!segmentId) {
        segmentId = createId("emseg");
        await client.query(
          `insert into email_segment
             (id, store_id, name, description, rules, status,
              estimated_count, created_at, updated_at)
           values ($1,$2,$3,$4,$5::jsonb,'active',0,now(),now())`,
          [
            segmentId,
            STORE_ID,
            segment.name,
            `Imported from Klaviyo segment ${segment.id}`,
            JSON.stringify({
              match: "all",
              conditions: [
                { field: "tags", operator: "contains", value: tag },
              ],
            }),
          ],
        );
      } else {
        await client.query(
          `update email_segment
           set name=$1, description=$2, updated_at=now()
           where id=$3`,
          [
            segment.name,
            `Imported from Klaviyo segment ${segment.id}`,
            segmentId,
          ],
        );
      }

      // Refresh membership from subscribed + tag
      const matches = await client.query(
        `select id, email from email_subscriber
         where store_id=$1 and subscribed=true and deleted_at is null
           and properties->'tags' ? $2`,
        [STORE_ID, tag],
      );
      await client.query(
        `delete from email_segment_member where segment_id=$1`,
        [segmentId],
      );
      const now = new Date();
      for (const row of matches.rows) {
        await client.query(
          `insert into email_segment_member
             (email, matched_at, segment_id, subscriber_id)
           values ($1,$2,$3,$4)
           on conflict (segment_id, subscriber_id) do nothing`,
          [normalizeEmail(row.email), now, segmentId, row.id],
        );
      }
      await client.query(
        `update email_segment
         set estimated_count=$1, last_evaluated_at=$2, updated_at=$2
         where id=$3`,
        [matches.rows.length, now, segmentId],
      );

      summary.push({
        name: segment.name,
        klaviyoId: segment.id,
        ermesId: segmentId,
        profiles: members.length,
        tagged,
        created,
        missingUnsub,
        members: matches.rows.length,
      });
      console.log(
        `  → Ermes ${segmentId}: ${matches.rows.length} members (tagged ${tagged}, created ${created}, skipped unsubscribed missing ${missingUnsub})`,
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
