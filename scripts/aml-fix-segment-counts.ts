/**
 * AML NZ+AU: backfill purchase properties and realign lifecycle segments.
 * Does not enable delivery, activate flows, or send marketing.
 */
import { getMessagingService } from "../packages/db/src/service.ts";
import { getPool } from "../packages/db/src/client.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";

const NZ_SHOP = "alphamenslabnz.myshopify.com";
const AU_SHOP = "alpha-mens-lab-nz.myshopify.com";

/** Soft-deleted Klaviyo past-customer tags (buyer signal when order_count missing). */
const NZ_PAST_TAGS = [
  "klaviyo:Sr7fL3", // Win-Back Opportunities (Shopify) ~2907
  "klaviyo:VVjCz5", // NZ — Past Customers — No Orders Since May 1, 2026 ~2829
  "klaviyo:SJhbVq", // Inactive 90d – Past customers ~2553
  "klaviyo:SBBn6g", // Inactive 120d – Past customers ~2485
  "klaviyo:YwtSan", // Inactive 180d – Past customers ~2387
];

const AU_PAST_TAGS = [
  "klaviyo:RWQijn", // Inactive 90d – Past customers
  "klaviyo:TmFa4X", // Inactive 120d – Past customers
  "klaviyo:WvWTeN", // Inactive 180d – Past customers
];

async function snapshot(label: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `
    SELECT CASE WHEN store_id=$1 THEN 'NZ' ELSE 'AU' END AS m,
      count(*) FILTER (WHERE subscribed) AS sub,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0) AS buyers,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)=0) AS never_buyers,
      count(*) FILTER (WHERE subscribed AND properties ? 'last_order_at') AS has_loa,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0
        AND (properties->>'last_order_at')::timestamptz >= now() - interval '90 days') AS buyers_90,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0
        AND (
          NOT (properties ? 'last_order_at')
          OR (properties->>'last_order_at')::timestamptz < now() - interval '90 days'
        )) AS buyers_lapsed_or_unknown_loa
    FROM email_subscriber
    WHERE store_id = ANY($2) AND deleted_at IS NULL
    GROUP BY 1
    ORDER BY 1
    `,
    [NZ, [NZ, AU]],
  );
  console.log(label, JSON.stringify(rows, null, 2));
  return rows;
}

async function backfillFromOrders(storeId: string, shop: string) {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `
    WITH ord AS (
      SELECT lower(payload->>'email') AS email,
             count(*)::int AS n_orders,
             max((payload->>'createdAt')::timestamptz) AS last_at
      FROM shopify_object
      WHERE shop_domain = $2 AND kind = 'order'
        AND coalesce(payload->>'email','') <> ''
        AND payload->>'cancelledAt' IS NULL
      GROUP BY 1
    )
    UPDATE email_subscriber s
    SET properties = jsonb_set(
          jsonb_set(
            COALESCE(s.properties, '{}'::jsonb),
            '{order_count}',
            to_jsonb(
              GREATEST(
                COALESCE((s.properties->>'order_count')::numeric, 0),
                ord.n_orders
              )
            ),
            true
          ),
          '{last_order_at}',
          to_jsonb(
            CASE
              WHEN s.properties ? 'last_order_at'
                AND (s.properties->>'last_order_at')::timestamptz >= ord.last_at
              THEN s.properties->>'last_order_at'
              ELSE to_char(ord.last_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            END
          ),
          true
        ),
        updated_at = now()
    FROM ord
    WHERE s.store_id = $1
      AND s.deleted_at IS NULL
      AND lower(s.email) = ord.email
    `,
    [storeId, shop],
  );
  return rowCount ?? 0;
}

async function backfillFromCustomerNumberOfOrders(
  storeId: string,
  shop: string,
) {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `
    WITH cust AS (
      SELECT lower(payload->'defaultEmailAddress'->>'emailAddress') AS email,
             COALESCE((payload->>'numberOfOrders')::int, 0) AS n_orders,
             NULLIF(payload->'lastOrder'->>'createdAt', '') AS last_at,
             NULLIF(payload->'amountSpent'->>'amount', '')::numeric AS spent
      FROM shopify_object
      WHERE shop_domain = $2 AND kind = 'customer'
        AND coalesce(payload->'defaultEmailAddress'->>'emailAddress','') <> ''
        AND COALESCE((payload->>'numberOfOrders')::int, 0) > 0
    )
    UPDATE email_subscriber s
    SET properties = COALESCE(s.properties, '{}'::jsonb)
          || jsonb_strip_nulls(jsonb_build_object(
               'order_count', GREATEST(
                 COALESCE((s.properties->>'order_count')::numeric, 0),
                 cust.n_orders
               ),
               'total_spent', GREATEST(
                 COALESCE((s.properties->>'total_spent')::numeric, 0),
                 COALESCE(cust.spent, 0)
               ),
               'last_order_at', CASE
                 WHEN cust.last_at IS NULL THEN s.properties->>'last_order_at'
                 WHEN NOT (s.properties ? 'last_order_at') THEN cust.last_at
                 WHEN (s.properties->>'last_order_at')::timestamptz >= cust.last_at::timestamptz
                   THEN s.properties->>'last_order_at'
                 ELSE cust.last_at
               END
             )),
        updated_at = now()
    FROM cust
    WHERE s.store_id = $1
      AND s.deleted_at IS NULL
      AND lower(s.email) = cust.email
    `,
    [storeId, shop],
  );
  return rowCount ?? 0;
}

async function backfillFromPastTags(
  storeId: string,
  tags: string[],
  fallbackLastOrderAt: string,
) {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `
    UPDATE email_subscriber s
    SET properties = COALESCE(s.properties, '{}'::jsonb)
          || jsonb_build_object(
               'order_count', GREATEST(COALESCE((s.properties->>'order_count')::numeric, 0), 1)
             )
          || CASE
               WHEN s.properties ? 'last_order_at' THEN '{}'::jsonb
               ELSE jsonb_build_object('last_order_at', $3::text)
             END,
        updated_at = now()
    WHERE s.store_id = $1
      AND s.deleted_at IS NULL
      AND s.subscribed
      AND COALESCE((s.properties->>'order_count')::numeric, 0) = 0
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(COALESCE(s.properties->'tags', '[]'::jsonb)) t
        WHERE t = ANY($2::text[])
      )
    `,
    [storeId, tags, fallbackLastOrderAt],
  );
  return rowCount ?? 0;
}

/** Existing buyers missing last_order_at but tagged as past/inactive customers. */
async function backfillMissingLoaForPastBuyers(
  storeId: string,
  tags: string[],
  fallbackLastOrderAt: string,
) {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `
    UPDATE email_subscriber s
    SET properties = COALESCE(s.properties, '{}'::jsonb)
          || jsonb_build_object('last_order_at', $3::text),
        updated_at = now()
    WHERE s.store_id = $1
      AND s.deleted_at IS NULL
      AND s.subscribed
      AND COALESCE((s.properties->>'order_count')::numeric, 0) > 0
      AND NOT (s.properties ? 'last_order_at')
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(COALESCE(s.properties->'tags', '[]'::jsonb)) t
        WHERE t = ANY($2::text[])
      )
    `,
    [storeId, tags, fallbackLastOrderAt],
  );
  return rowCount ?? 0;
}

async function ensureBuyersSegment(
  service: ReturnType<typeof getMessagingService>,
  storeId: string,
  label: "NZ" | "AU",
) {
  const existing = (await service.listEmailSegments()).find(
    (s) =>
      s.store_id === storeId &&
      !s.deleted_at &&
      String(s.name) === `${label} · Buyers (subscribed)`,
  );
  if (existing) {
    await service.refreshEmailSegmentMembers(String(existing.id));
    return String(existing.id);
  }
  const [row] = await service.createEmailSegments([
    {
      store_id: storeId,
      name: `${label} · Buyers (subscribed)`,
      description: "Subscribed with order_count > 0 (native)",
      status: "active",
      rules: {
        match: "all",
        conditions: [
          { field: "subscribed", operator: "equals", value: true },
          {
            field: "properties.order_count",
            operator: "greater_than",
            value: 0,
          },
        ],
      },
    },
  ]);
  return String(row.id);
}

async function refreshLifecycleSegments(
  service: ReturnType<typeof getMessagingService>,
  storeId: string,
  label: "NZ" | "AU",
) {
  const segs = (await service.listEmailSegments()).filter(
    (s) =>
      s.store_id === storeId &&
      !s.deleted_at &&
      String(s.name).startsWith(`${label} ·`),
  );
  const out: Record<string, number> = {};
  for (const seg of segs) {
    const preview = await service.refreshEmailSegmentMembers(String(seg.id));
    out[String(seg.name)] = preview.count;
  }
  return out;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const before = await snapshot("before");

  const fromOrdersNz = await backfillFromOrders(NZ, NZ_SHOP);
  const fromOrdersAu = await backfillFromOrders(AU, AU_SHOP);
  const fromCustNz = await backfillFromCustomerNumberOfOrders(NZ, NZ_SHOP);
  const fromCustAu = await backfillFromCustomerNumberOfOrders(AU, AU_SHOP);
  // Historical NZ buyers: Klaviyo past-customer tags, no usable Shopify numberOfOrders.
  // Fallback last_order_at = day before "No Orders Since May 1, 2026" cutover.
  const fromTagsNz = await backfillFromPastTags(
    NZ,
    NZ_PAST_TAGS,
    "2026-04-30T12:00:00.000Z",
  );
  // AU tags already align with order_count; still fill any residual oc=0 tagged past buyers.
  const fromTagsAu = await backfillFromPastTags(
    AU,
    AU_PAST_TAGS,
    "2026-04-30T12:00:00.000Z",
  );
  const loaPastNz = await backfillMissingLoaForPastBuyers(
    NZ,
    NZ_PAST_TAGS,
    "2026-04-30T12:00:00.000Z",
  );
  const loaPastAu = await backfillMissingLoaForPastBuyers(
    AU,
    AU_PAST_TAGS,
    "2026-04-30T12:00:00.000Z",
  );

  console.log(
    JSON.stringify({
      backfill: {
        fromOrdersNz,
        fromOrdersAu,
        fromCustNz,
        fromCustAu,
        fromTagsNz,
        fromTagsAu,
        loaPastNz,
        loaPastAu,
      },
    }),
  );

  const afterProps = await snapshot("after_props");

  const service = getMessagingService();
  const buyersNz = await ensureBuyersSegment(service, NZ, "NZ");
  const buyersAu = await ensureBuyersSegment(service, AU, "AU");
  const refreshNz = await refreshLifecycleSegments(service, NZ, "NZ");
  const refreshAu = await refreshLifecycleSegments(service, AU, "AU");

  const pool = getPool();
  const { rows: delivery } = await pool.query(
    `SELECT id, name, delivery_enabled FROM ermes_store WHERE id = ANY($1)`,
    [[NZ, AU]],
  );
  const { rows: flows } = await pool.query(
    `SELECT store_id, name, status,
       (steps::text LIKE '%skip_if_event_types_since_start%') AS has_skip
     FROM email_flow
     WHERE store_id = ANY($1) AND deleted_at IS NULL
     ORDER BY store_id, name`,
    [[NZ, AU]],
  );

  console.log(
    JSON.stringify(
      {
        buyers_segments: { buyersNz, buyersAu },
        refreshNz,
        refreshAu,
        delivery,
        flows,
        before,
        afterProps,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
