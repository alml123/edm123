/**
 * Full Shopify customer crawl → authoritative order_count / last_order_at / total_spent
 * for AML NZ + AU. Then refresh lifecycle segments.
 * Does not enable delivery, activate flows, or send marketing.
 */
import { getMessagingService } from "../packages/db/src/service.ts";
import { getPool } from "../packages/db/src/client.ts";
import {
  CUSTOMER_SYNC_FIELDS,
  syncCustomer,
} from "../packages/shopify/src/catalog.ts";
import { shopifyClientForStore } from "../packages/shopify/src/client.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";

async function snapshot(label: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `
    SELECT CASE WHEN store_id=$1 THEN 'NZ' ELSE 'AU' END AS m,
      count(*) FILTER (WHERE subscribed) AS sub,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0) AS buyers,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)=0) AS never,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0
        AND properties ? 'last_order_at'
        AND (properties->>'last_order_at')::timestamptz >= now() - interval '90 days') AS recent90,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0
        AND properties ? 'last_order_at'
        AND (properties->>'last_order_at')::timestamptz < now() - interval '90 days') AS lapsed90,
      count(*) FILTER (WHERE subscribed AND COALESCE((properties->>'order_count')::numeric,0)>0
        AND NOT (properties ? 'last_order_at')) AS buyers_no_loa
    FROM email_subscriber
    WHERE store_id = ANY($2) AND deleted_at IS NULL
    GROUP BY 1 ORDER BY 1
    `,
    [NZ, [NZ, AU]],
  );
  console.log(label, JSON.stringify(rows));
  return rows;
}

async function crawlStore(storeId: string, label: string) {
  const client = await shopifyClientForStore(storeId);
  let after: string | null = null;
  let pages = 0;
  let nodes = 0;
  let buyers = 0;
  for (;;) {
    const data = await client.graphql(
      `query ErmesReconcileCustomers($after:String){
        customers(first:100, after:$after, sortKey:ID){
          pageInfo { hasNextPage endCursor }
          nodes { ${CUSTOMER_SYNC_FIELDS} }
        }
      }`,
      { after },
    );
    const conn = data.customers;
    if (!conn?.nodes || !conn.pageInfo) {
      throw new Error(`${label}: incomplete customers page`);
    }
    for (const node of conn.nodes) {
      await syncCustomer(client.credentials.shop, node);
      nodes += 1;
      if (Number(node.numberOfOrders ?? 0) > 0) buyers += 1;
    }
    pages += 1;
    if (pages % 10 === 0) {
      console.log(
        JSON.stringify({
          label,
          pages,
          nodes,
          shopify_buyers_seen: buyers,
        }),
      );
    }
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    if (!after) throw new Error(`${label}: missing endCursor`);
  }
  return { label, pages, nodes, shopify_buyers_seen: buyers };
}

async function forceFromShopifyObjects() {
  const pool = getPool();
  const stores = [
    { storeId: NZ, shop: "alphamenslabnz.myshopify.com" },
    { storeId: AU, shop: "alpha-mens-lab-nz.myshopify.com" },
  ];
  const counts: Record<string, number> = {};
  for (const { storeId, shop } of stores) {
    const { rowCount } = await pool.query(
      `
      WITH cust AS (
        SELECT lower(payload->'defaultEmailAddress'->>'emailAddress') AS email,
               COALESCE((payload->>'numberOfOrders')::int,0) AS norders,
               COALESCE(NULLIF(payload->'amountSpent'->>'amount','')::numeric,0) AS spent,
               NULLIF(payload->'amountSpent'->>'currencyCode','') AS currency,
               NULLIF(payload->'lastOrder'->>'createdAt','') AS last_at
        FROM shopify_object
        WHERE shop_domain=$2 AND kind='customer'
          AND coalesce(payload->'defaultEmailAddress'->>'emailAddress','')<>''
      )
      UPDATE email_subscriber s
      SET properties = CASE
            WHEN cust.norders > 0 AND cust.last_at IS NOT NULL THEN
              (COALESCE(s.properties,'{}'::jsonb) || jsonb_build_object(
                'order_count', cust.norders,
                'total_spent', cust.spent,
                'last_order_at', cust.last_at
              ) || CASE WHEN cust.currency IS NOT NULL THEN jsonb_build_object('currency', cust.currency) ELSE '{}'::jsonb END)
            WHEN cust.norders > 0 THEN
              ((COALESCE(s.properties,'{}'::jsonb) || jsonb_build_object(
                'order_count', cust.norders,
                'total_spent', cust.spent
              ) || CASE WHEN cust.currency IS NOT NULL THEN jsonb_build_object('currency', cust.currency) ELSE '{}'::jsonb END)
              - 'last_order_at')
            ELSE
              ((COALESCE(s.properties,'{}'::jsonb) || jsonb_build_object(
                'order_count', 0,
                'total_spent', cust.spent
              ) || CASE WHEN cust.currency IS NOT NULL THEN jsonb_build_object('currency', cust.currency) ELSE '{}'::jsonb END)
              - 'last_order_at')
          END,
          updated_at = now()
      FROM cust
      WHERE s.store_id=$1 AND s.deleted_at IS NULL AND lower(s.email)=cust.email
      `,
      [storeId, shop],
    );
    counts[storeId] = rowCount ?? 0;
  }
  return counts;
}

async function bumpFromLocalOrders(storeId: string, shop: string) {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `
    WITH ord AS (
      SELECT lower(payload->>'email') AS email,
             count(*)::int AS n_orders,
             max((payload->>'createdAt')::timestamptz) AS last_at
      FROM shopify_object
      WHERE shop_domain=$2 AND kind='order'
        AND coalesce(payload->>'email','')<>''
        AND payload->>'cancelledAt' IS NULL
      GROUP BY 1
    )
    UPDATE email_subscriber s
    SET properties = jsonb_set(
          jsonb_set(
            COALESCE(s.properties,'{}'::jsonb),
            '{order_count}',
            to_jsonb(GREATEST(
              COALESCE((s.properties->>'order_count')::numeric,0),
              ord.n_orders
            )),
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
    WHERE s.store_id=$1 AND s.deleted_at IS NULL AND lower(s.email)=ord.email
    `,
    [storeId, shop],
  );
  return rowCount ?? 0;
}

async function refreshAll() {
  const service = getMessagingService();
  const segs = (await service.listEmailSegments()).filter(
    (s) =>
      (s.store_id === NZ || s.store_id === AU) &&
      !s.deleted_at &&
      (String(s.name).startsWith("NZ ·") || String(s.name).startsWith("AU ·")),
  );
  const out: Record<string, number> = {};
  for (const seg of segs) {
    const preview = await service.refreshEmailSegmentMembers(String(seg.id));
    out[String(seg.name)] = preview.count;
  }
  return out;
}

async function shopifyTruth() {
  const pool = getPool();
  const { rows } = await pool.query(
    `
    SELECT shop_domain,
      count(*) FILTER (WHERE COALESCE((payload->>'numberOfOrders')::int,0)>0) AS buyers,
      count(*) FILTER (
        WHERE COALESCE((payload->>'numberOfOrders')::int,0)>0
          AND payload->'defaultEmailAddress'->>'marketingState'='SUBSCRIBED'
      ) AS mkt_buyers,
      count(*) FILTER (
        WHERE COALESCE((payload->>'numberOfOrders')::int,0)=0
          AND payload->'defaultEmailAddress'->>'marketingState'='SUBSCRIBED'
      ) AS mkt_never,
      count(*) FILTER (
        WHERE payload->'lastOrder' IS NOT NULL AND payload->'lastOrder' != 'null'::jsonb
      ) AS has_last_order
    FROM shopify_object
    WHERE kind='customer'
      AND shop_domain IN ('alphamenslabnz.myshopify.com','alpha-mens-lab-nz.myshopify.com')
    GROUP BY 1
    `,
  );
  return rows;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const before = await snapshot("before");

  const nz = await crawlStore(NZ, "NZ");
  console.log("crawl_done", JSON.stringify(nz));
  const au = await crawlStore(AU, "AU");
  console.log("crawl_done", JSON.stringify(au));

  // Force subscriber purchase fields from shopify_object (authoritative per-store).
  const forced = await forceFromShopifyObjects();
  console.log("force_from_objects", JSON.stringify(forced));

  const bumpNz = await bumpFromLocalOrders(NZ, "alphamenslabnz.myshopify.com");
  const bumpAu = await bumpFromLocalOrders(
    AU,
    "alpha-mens-lab-nz.myshopify.com",
  );
  const afterCrawl = await snapshot("after_crawl");
  const truth = await shopifyTruth();
  const refreshed = await refreshAll();

  const pool = getPool();
  const { rows: delivery } = await pool.query(
    `SELECT id,name,delivery_enabled FROM ermes_store WHERE id=ANY($1)`,
    [[NZ, AU]],
  );
  const { rows: flows } = await pool.query(
    `SELECT store_id,name,status FROM email_flow
     WHERE store_id=ANY($1) AND deleted_at IS NULL ORDER BY 1,2`,
    [[NZ, AU]],
  );

  console.log(
    JSON.stringify(
      {
        crawls: { nz, au },
        bumps: { bumpNz, bumpAu },
        shopify_object_truth: truth,
        before,
        afterCrawl,
        refreshed,
        delivery,
        flows,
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
