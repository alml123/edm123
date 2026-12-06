#!/usr/bin/env node
/**
 * Backfill email_subscriber.properties.order_count / total_spent from shopify_object orders.
 * Env: DATABASE_URL
 */
import pg from "pg";

const DATABASE_URL = process.env.DATABASE_URL || "";
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  const result = await client.query(`
    with order_stats as (
      select
        lower(payload->>'email') as email,
        count(*)::int as order_count,
        coalesce(sum((payload->'currentTotalPriceSet'->'shopMoney'->>'amount')::numeric), 0) as total_spent,
        max(payload->>'createdAt') as last_order_at,
        max(payload->'currentTotalPriceSet'->'shopMoney'->>'currencyCode') as currency
      from shopify_object
      where kind = 'order'
        and payload->>'email' is not null
        and payload->>'email' <> ''
        and payload->>'cancelledAt' is null
      group by 1
    )
    update email_subscriber s
    set
      properties = coalesce(s.properties, '{}'::jsonb) || jsonb_build_object(
        'order_count', o.order_count,
        'total_spent', o.total_spent::float,
        'last_order_at', o.last_order_at,
        'currency', coalesce(o.currency, 'NZD')
      ),
      updated_at = now()
    from order_stats o
    where s.deleted_at is null
      and lower(s.email) = o.email
    returning s.id
  `);
  console.log(`Updated ${result.rowCount} subscribers with spend data`);
} finally {
  await client.end();
}
