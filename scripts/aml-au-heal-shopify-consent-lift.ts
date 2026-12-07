/**
 * AU-only: re-sync Shopify customers who are SUBSCRIBED in Admin but false /
 * shopify-suppressed in Ermes, after the syncCustomer lift fix.
 *
 * Usage:
 *   DATABASE_URL=... ERMES_ENCRYPTION_KEY=... npx tsx scripts/aml-au-heal-shopify-consent-lift.ts
 *   ... --write
 */
import { getPool } from "@ermes/db";
import {
  loadShopifyCredentialsForStore,
  ShopifyClient,
  syncCustomer,
} from "@ermes/shopify";

const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const write = process.argv.includes("--write");

async function main() {
  const pool = getPool();
  const creds = await loadShopifyCredentialsForStore(AU);
  const client = new ShopifyClient(creds);

  const candidates = (
    await pool.query(
      `SELECT s.email, s.subscribed, s.properties->>'shopify_customer_id' AS customer_id,
              EXISTS(
                SELECT 1 FROM message_suppression m
                WHERE m.store_id=s.store_id AND m.email=s.email AND m.active
                  AND m.reason='unsubscribe' AND m.source IN ('shopify-sync','shopify-import')
              ) AS shopify_suppressed
       FROM email_subscriber s
       WHERE s.store_id=$1 AND s.deleted_at IS NULL
         AND s.properties->>'shopify_customer_id' IS NOT NULL
         AND (
           s.subscribed = false
           OR EXISTS(
             SELECT 1 FROM message_suppression m
             WHERE m.store_id=s.store_id AND m.email=s.email AND m.active
               AND m.reason='unsubscribe' AND m.source IN ('shopify-sync','shopify-import')
           )
         )
       ORDER BY COALESCE((s.properties->>'last_order_at')::timestamptz, s.updated_at) DESC NULLS LAST
       LIMIT 800`,
      [AU],
    )
  ).rows as {
    email: string;
    subscribed: boolean;
    customer_id: string;
    shopify_suppressed: boolean;
  }[];

  const results: Array<Record<string, unknown>> = [];
  for (const row of candidates) {
    const data = await client.graphql(
      `query($id:ID!){customer(id:$id){id firstName lastName updatedAt numberOfOrders
        amountSpent{amount currencyCode} lastOrder{createdAt}
        defaultEmailAddress{emailAddress marketingState marketingUpdatedAt}}}`,
      { id: row.customer_id },
    );
    const customer = data.customer;
    const mkt = customer?.defaultEmailAddress?.marketingState ?? null;
    const entry = {
      email: row.email,
      before_subscribed: row.subscribed,
      shopify_suppressed: row.shopify_suppressed,
      marketingState: mkt,
      action: "skip",
    };
    if (mkt === "SUBSCRIBED") {
      entry.action = write ? "syncCustomer" : "would_sync";
      if (write && customer) await syncCustomer(creds.shop, customer);
    }
    results.push(entry);
  }

  const lifted = results.filter((r) =>
    ["syncCustomer", "would_sync"].includes(String(r.action)),
  );
  console.log(
    JSON.stringify(
      {
        write,
        candidates: candidates.length,
        shopify_subscribed_mismatch: lifted.length,
        sample: lifted.slice(0, 25),
        unchanged: results.length - lifted.length,
      },
      null,
      2,
    ),
  );
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await getPool().end();
  } catch {}
  process.exit(1);
});
