import {
  attributeShopOrders,
  getPool,
  getMessagingService,
  resolveStoreId,
  storeRow,
} from "@ermes/db";
import type { ShopifyClient, Json } from "./client.js";
import {
  transaction,
  stableId,
  date,
  emailOf,
  gid,
  persistEvent,
  connector,
  setCursor,
  type DB,
} from "./store.js";

export const PRODUCT_FIELDS = `id title handle status updatedAt onlineStoreUrl featuredMedia { preview { image { url altText } } }`;
export const VARIANT_FIELDS = `id title sku price availableForSale inventoryQuantity inventoryItem { id } media(first:1) { nodes { preview { image { url altText } } } }`;
export const CUSTOMER_SYNC_FIELDS = `id firstName lastName updatedAt numberOfOrders amountSpent { amount currencyCode } lastOrder { createdAt } defaultEmailAddress { emailAddress marketingState marketingUpdatedAt }`;
export const ORDER_FIELDS = `id name email test createdAt updatedAt cancelledAt currencyCode discountCodes customer { id } currentTotalPriceSet { shopMoney { amount currencyCode } }`;

export function money(value: unknown): bigint {
  const match = String(value ?? "0").match(/^(\d{1,18})(?:\.(\d{1,6}))?$/);
  if (!match) throw new Error("Invalid Shopify money value");
  return (
    BigInt(match[1]) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0"))
  );
}
export function moneyText(value: bigint) {
  return `${value / 1_000_000n}.${String(value % 1_000_000n).padStart(6, "0")}`
    .replace(/0+$/, " ")
    .trim()
    .replace(/\.$/, "");
}
export function lineItems(payload: Json) {
  return (Array.isArray(payload.line_items) ? payload.line_items : []).map(
    (i: Json) => {
      const quantity = Number(i.quantity);
      if (!Number.isSafeInteger(quantity) || quantity < 1)
        throw new Error("Invalid Shopify item quantity");
      const unit = i.price_set?.presentment_money?.amount ?? i.price ?? "0";
      const total =
        money(unit) * BigInt(quantity) - money(i.total_discount ?? "0");
      return {
        title: i.product_title ?? i.title,
        variant_title: i.variant_title,
        quantity,
        sku: i.sku,
        product_id: gid("Product", i.product_id),
        variant_id: gid("ProductVariant", i.variant_id),
        product_url: i.product_url,
        thumbnail: i.thumbnail,
        image_alt: i.image_alt,
        unit_price: String(unit),
        line_price: moneyText(total < 0n ? 0n : total),
      };
    },
  );
}
export async function enrichItems(client: ShopifyClient, payload: Json) {
  const ids = [
    ...new Set<string>(
      (payload.line_items ?? [])
        .map((i: Json) => gid("ProductVariant", i.variant_id))
        .filter(Boolean),
    ),
  ];
  const nodes = new Map<string, Json>();
  for (let start = 0; start < ids.length; start += 100) {
    const data = await client.graphql(
      `query ErmesLineItems($ids:[ID!]!){nodes(ids:$ids){...on ProductVariant{${VARIANT_FIELDS} product { ${PRODUCT_FIELDS} }}}}`,
      { ids: ids.slice(start, start + 100) },
    );
    if (!Array.isArray(data.nodes))
      throw new Error("Shopify returned incomplete product metadata");
    for (const node of data.nodes) if (node) nodes.set(node.id, node);
  }
  return {
    ...payload,
    line_items: (payload.line_items ?? []).map((i: Json) => {
      const variant = nodes.get(gid("ProductVariant", i.variant_id) ?? "");
      const image =
        variant?.media?.nodes?.[0]?.preview?.image ??
        variant?.product.featuredMedia?.preview?.image;
      return {
        ...i,
        product_title: variant?.product.title ?? i.title,
        product_url: variant?.product.onlineStoreUrl,
        thumbnail: image?.url,
        image_alt: image?.altText,
      };
    }),
  };
}
export async function fetchProduct(client: ShopifyClient, id: string) {
  const product = (
    await client.graphql(
      `query ErmesProduct($id:ID!){product(id:$id){${PRODUCT_FIELDS}}}`,
      { id },
    )
  ).product;
  if (!product) return null;
  const variants: Json[] = [];
  let after: string | null = null;
  do {
    const data: Json = await client.graphql(
      `query ErmesProductVariants($id:ID!,$after:String){product(id:$id){variants(first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{${VARIANT_FIELDS}}}}}`,
      { id, after },
    );
    const page = data.product?.variants;
    if (
      !Array.isArray(page?.nodes) ||
      !page.pageInfo ||
      (page.pageInfo.hasNextPage &&
        (!page.pageInfo.endCursor || page.pageInfo.endCursor === after))
    )
      throw new Error("Incomplete Shopify variant page");
    variants.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return { ...product, variants };
}
export async function saveObject(
  shop: string,
  kind: string,
  object: Json,
  changed?: (db: DB, previous: Json | undefined) => Promise<void>,
) {
  const updated = date(object.updatedAt);
  if (!object.id || !updated)
    throw new Error("Shopify object lacks its ID or update timestamp");
  return transaction(async (db) => {
    const id = stableId(shop, kind, String(object.id));
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      id,
    ]);
    const before = (
      await db.query(
        "SELECT payload,source_updated_at FROM shopify_object WHERE id=$1",
        [id],
      )
    ).rows[0];
    if (before && before.source_updated_at > updated)
      return { changed: false, previous: before.payload };
    if (changed && JSON.stringify(before?.payload) !== JSON.stringify(object))
      await changed(db, before?.payload);
    await db.query(
      `INSERT INTO shopify_object(id,shop_domain,kind,external_id,payload,source_updated_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload,source_updated_at=EXCLUDED.source_updated_at,updated_at=now()`,
      [id, shop, kind, String(object.id), object, updated],
    );
    return {
      changed: JSON.stringify(before?.payload) !== JSON.stringify(object),
      previous: before?.payload as Json | undefined,
    };
  });
}
/**
 * A Shopify opt-in only counts as a *new* subscription when it is recent.
 * Older SUBSCRIBED states seen for the first time (back-fills, missed syncs)
 * are history, not a fresh signup, and must never receive a welcome email.
 */
export const SHOPIFY_WELCOME_WINDOW_MS = 72 * 3600_000;

export type SyncCustomerOptions = {
  /**
   * Allow a genuine new Shopify subscription (never subscribed -> SUBSCRIBED,
   * e.g. ticking "email me" at checkout) to enter this store's welcome flow.
   * Only the live webhook and the incremental poll pass this; the first full
   * import, re-syncs and repair scripts never do.
   */
  welcome?: boolean;
};

export async function syncCustomer(
  shop: string,
  customer: Json,
  options: SyncCustomerOptions = {},
) {
  const saved = await saveObject(shop, "customer", customer);
  if (!saved.changed && saved.previous) customer = saved.previous;
  const email = emailOf(customer.defaultEmailAddress?.emailAddress);
  if (!email) return;
  const storeId = await resolveStoreId({
    shopDomain: shop,
    fallbackToPrimary: false,
  });
  const optedIn = customer.defaultEmailAddress?.marketingState === "SUBSCRIBED";
  const marketingUpdatedAt = date(
    customer.defaultEmailAddress?.marketingUpdatedAt,
  );
  const freshOptIn = Boolean(
    optedIn &&
    marketingUpdatedAt &&
    Date.now() - +marketingUpdatedAt <= SHOPIFY_WELCOME_WINDOW_MS &&
    +marketingUpdatedAt <= Date.now() + 300_000,
  );
  const welcomeEvent = await transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `shopify-subscriber:${storeId}:${email}`,
    ]);
    // Respect deleted records and all existing local opt-outs. Imports never call
    // subscribeWithStatus, clear suppressions, or trigger newsletter flows.
    const existing = (
      await db.query(
        "SELECT * FROM email_subscriber WHERE store_id=$1 AND email=$2 ORDER BY deleted_at NULLS FIRST LIMIT 1",
        [storeId, email],
      )
    ).rows[0];
    if (existing?.deleted_at) return null;
    const mayWelcome =
      options.welcome === true &&
      freshOptIn &&
      (!existing || (!existing.subscribed && !existing.subscribed_at)) &&
      (await neverSubscribedBefore(db, storeId, email));
    let welcomeSubscriber: { id: string; subscribed_at: Date } | null = null;
    const amount = Number(customer.amountSpent?.amount);
    const orderCount = Number(customer.numberOfOrders);
    const lastOrderAt = date(customer.lastOrder?.createdAt);
    const properties: Record<string, unknown> = {
      shopify_customer_id: customer.id,
      shopify_shop: shop,
    };
    if (Number.isFinite(orderCount)) properties.order_count = orderCount;
    if (Number.isFinite(amount)) {
      properties.total_spent = amount;
      if (customer.amountSpent?.currencyCode)
        properties.currency = customer.amountSpent.currencyCode;
    }
    if (lastOrderAt) {
      properties.last_order_at = lastOrderAt.toISOString();
    }
    if (!existing) {
      const inserted = await db.query(
        `INSERT INTO email_subscriber(id,store_id,email,first_name,last_name,properties,subscribed,subscribed_at,subscription_source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'shopify-import') ON CONFLICT DO NOTHING RETURNING id,subscribed,subscribed_at`,
        [
          `emsub_${stableId(shop, email).slice(0, 32)}`,
          storeId,
          email,
          customer.firstName ?? null,
          customer.lastName ?? null,
          properties,
          optedIn,
          optedIn ? new Date(customer.updatedAt) : null,
        ],
      );
      if (inserted.rowCount) {
        await db.query(
          "INSERT INTO email_consent_event(email,action,source,occurred_at,metadata,store_id) VALUES($1,$2,'shopify-import',$3,$4,$5)",
          [
            email,
            optedIn ? "subscribed" : "unsubscribed",
            new Date(customer.updatedAt),
            { customer_id: customer.id },
            storeId,
          ],
        );
        const row = inserted.rows[0];
        if (mayWelcome && row.subscribed && row.subscribed_at)
          welcomeSubscriber = { id: row.id, subscribed_at: row.subscribed_at };
      }
    } else {
      // Shopify may create a customer as NOT_SUBSCRIBED then flip to SUBSCRIBED
      // at checkout. The old `subscribed AND optedIn` ratchet could never lift a
      // shopify-originated false, so marketing flows stayed suppressed forever.
      // Still never reverse a local Ermes opt-out (preferences / non-shopify).
      let nextSubscribed = Boolean(existing.subscribed) && optedIn;
      let liftedShopifyOptIn = false;
      if (optedIn && !existing.subscribed) {
        const localOptOut = (
          await db.query(
            `SELECT 1 FROM message_suppression
             WHERE store_id=$1 AND email=$2 AND active=true AND reason='unsubscribe'
               AND source NOT IN ('shopify-sync','shopify-import')
             LIMIT 1`,
            [storeId, email],
          )
        ).rowCount;
        if (!localOptOut) {
          nextSubscribed = true;
          liftedShopifyOptIn = true;
        }
      }
      const updated = await db.query(
        "UPDATE email_subscriber SET first_name=COALESCE($2,first_name),last_name=COALESCE($3,last_name),properties=COALESCE(properties,'{}') || $4::jsonb,subscribed=$5,subscribed_at=CASE WHEN $6 THEN COALESCE(subscribed_at,now()) ELSE subscribed_at END,unsubscribed_at=CASE WHEN $5 THEN NULL WHEN subscribed AND NOT $5 THEN now() ELSE unsubscribed_at END,updated_at=now() WHERE id=$1 RETURNING id,subscribed,subscribed_at",
        [
          existing.id,
          customer.firstName ?? null,
          customer.lastName ?? null,
          properties,
          nextSubscribed,
          liftedShopifyOptIn,
        ],
      );
      if (existing.subscribed && !optedIn)
        await db.query(
          "INSERT INTO email_consent_event(email,action,source,metadata,store_id) VALUES($1,'unsubscribed','shopify-sync',$2,$3)",
          [email, { customer_id: customer.id }, storeId],
        );
      if (liftedShopifyOptIn) {
        await db.query(
          "INSERT INTO email_consent_event(email,action,source,metadata,store_id) VALUES($1,'subscribed','shopify-sync',$2,$3)",
          [email, { customer_id: customer.id }, storeId],
        );
        const row = updated.rows[0];
        if (mayWelcome && row?.subscribed && row.subscribed_at)
          welcomeSubscriber = { id: row.id, subscribed_at: row.subscribed_at };
      }
    }
    if (optedIn)
      // Clear Shopify-originated opt-outs inside the same commit as the welcome
      // event, so the welcome send never races a stale shopify-sync suppression.
      await db.query(
        `UPDATE message_suppression SET active=false
         WHERE store_id=$1 AND email=$2 AND active=true AND reason='unsubscribe'
           AND source IN ('shopify-sync','shopify-import')`,
        [storeId, email],
      );
    if (!welcomeSubscriber) return null;
    // Any other active suppression (local unsubscribe, bounce, complaint):
    // never welcome.
    const suppressed = (
      await db.query(
        "SELECT 1 FROM message_suppression WHERE store_id=$1 AND email=$2 AND active=true LIMIT 1",
        [storeId, email],
      )
    ).rowCount;
    if (suppressed) return null;
    const store = await storeRow(storeId);
    const subscribedAt = new Date(welcomeSubscriber.subscribed_at);
    const eventId = `newsletter.subscribed:${welcomeSubscriber.id}:${subscribedAt.toISOString()}`;
    // Same durable-outbox shape as native storefront signups: the worker
    // re-checks the subscriber is still subscribed with this exact
    // subscribed_at before any flow starts, and triggers only this store.
    await persistEvent(db, {
      source: "shopify",
      type: "newsletter.subscribed",
      eventId,
      occurredAt: subscribedAt.toISOString(),
      context: { email, store_id: storeId, shopify_shop: shop },
      payload: {
        subscription_recorded: true,
        email,
        first_name: customer.firstName ?? "",
        subscribed_at: subscribedAt.toISOString(),
        store_id: storeId,
        store_name: store.merchant?.storeName ?? store.name ?? "",
        store_url: store.merchant?.storefrontUrl ?? `https://${shop}`,
        signup_source: "shopify",
        shopify_customer_id: customer.id,
      },
    });
    return eventId;
  });
  if (welcomeEvent) {
    console.info("[shopify] new Shopify subscriber queued for welcome flow", {
      shop,
      storeId,
      eventId: welcomeEvent,
    });
    // The connector worker drains the commerce outbox at the end of this
    // same sync tick, so the welcome flow starts within the tick.
  }
  if (!optedIn)
    await getMessagingService().recordSuppression(
      email,
      "unsubscribe",
      "shopify-sync",
      storeId,
    );
  // (SUBSCRIBED: shopify-originated unsubscribe suppressions were cleared in
  // the transaction above; local preferences/list-unsub ones survive.)
}

/**
 * True only if this email has never been subscribed in this store and has
 * never entered this store's welcome (newsletter.subscribed) flow. Guarantees
 * one welcome per person per store, ever.
 */
async function neverSubscribedBefore(db: DB, storeId: string, email: string) {
  const consent = await db.query(
    "SELECT 1 FROM email_consent_event WHERE store_id=$1 AND email=$2 AND action='subscribed' LIMIT 1",
    [storeId, email],
  );
  if (consent.rowCount) return false;
  const runs = await db.query(
    `SELECT 1 FROM email_flow_run r JOIN email_flow f ON f.id=r.flow_id
     WHERE f.store_id=$1 AND f.trigger_event='newsletter.subscribed'
       AND lower(r.subscriber_email)=$2 LIMIT 1`,
    [storeId, email],
  );
  return !runs.rowCount;
}
export async function syncProduct(
  client: ShopifyClient,
  product: Json,
  live = false,
) {
  const shop = client.credentials.shop;
  const currency = live
    ? (await client.graphql("query ErmesCurrency {shop{currencyCode}}")).shop
        .currencyCode
    : null;
  await saveObject(shop, "product", product, async (db, previous) => {
    if (!live || !previous || product.status !== "ACTIVE") return;
    for (const variant of product.variants) {
      const old = previous.variants?.find((v: Json) => v.id === variant.id);
      if (!old) continue;
      const events: ("product.back_in_stock" | "product.price_drop")[] = [];
      if (!old.availableForSale && variant.availableForSale)
        events.push("product.back_in_stock" as const);
      if (money(variant.price) < money(old.price))
        events.push("product.price_drop" as const);
      for (const type of events)
        await persistEvent(db, {
          source: "shopify",
          type,
          eventId: `${type}:shopify:${stableId(shop, variant.id, product.updatedAt, type, JSON.stringify(old), JSON.stringify(variant))}`,
          occurredAt: product.updatedAt,
          context: { shop_domain: shop },
          payload: {
            product_id: product.id,
            variant_id: variant.id,
            product_handle: product.handle,
            product_title: product.title,
            product_url: product.onlineStoreUrl,
            variant_sku: variant.sku,
            variant_title: variant.title,
            old_price: old.price,
            current_price: variant.price,
            currency,
            product_image_url:
              variant.media?.nodes?.[0]?.preview?.image?.url ??
              product.featuredMedia?.preview?.image?.url,
          },
        });
    }
  });
}
export async function syncResourcePage(
  client: ShopifyClient,
  kind: "customers" | "products" | "orders",
  now = new Date(),
) {
  const shop = client.credentials.shop,
    state = await connector(shop);
  if (!state?.enabled) return;
  const cursor = state.cursors[kind] ?? {};
  if (cursor.completedAt && +now - +new Date(cursor.completedAt) < 15 * 60_000)
    return;
  const until = date(cursor.until, now)!;
  const since = date(cursor.watermark);
  const parts = [`updated_at:<='${until.toISOString()}'`];
  if (since)
    parts.push(`updated_at:>='${new Date(+since - 600_000).toISOString()}'`);
  if (kind === "orders")
    parts.push(
      `created_at:>='${new Date(+now - 60 * 86400_000).toISOString()}'`,
    );
  const fields =
    kind === "customers"
      ? CUSTOMER_SYNC_FIELDS
      : kind === "products"
        ? PRODUCT_FIELDS
        : ORDER_FIELDS;
  const result = (
    await client.graphql(
      `query ErmesSync${kind}($query:String!,$after:String){${kind}(first:${kind === "products" ? 10 : 100},query:$query,after:$after,sortKey:UPDATED_AT){pageInfo{hasNextPage endCursor}nodes{${fields}}}}`,
      { query: parts.join(" "), after: cursor.after ?? null },
    )
  )[kind];
  if (
    !Array.isArray(result?.nodes) ||
    !result.pageInfo ||
    (result.pageInfo.hasNextPage &&
      (!result.pageInfo.endCursor ||
        result.pageInfo.endCursor === cursor.after))
  )
    throw new Error("Incomplete Shopify sync page");
  const syncedOrderIds: string[] = [];
  for (const node of result.nodes) {
    // Incremental polls (watermark set) may welcome fresh opt-ins the webhook
    // missed; the first full import never does.
    if (kind === "customers")
      await syncCustomer(shop, node, { welcome: Boolean(since) });
    else if (kind === "products") {
      const product = await fetchProduct(client, node.id);
      if (product) await syncProduct(client, product);
    } else {
      await saveObject(shop, "order", node);
      syncedOrderIds.push(String(node.id));
      const orderEmail = emailOf(node.email);
      if (orderEmail) {
        await getMessagingService().recomputeSubscriberSpend({
          email: orderEmail,
          // Only this shop's orders, written only to this shop's store.
          storeId: await resolveStoreId({
            shopDomain: shop,
            fallbackToPrimary: false,
          }),
        });
      }
    }
  }
  if (syncedOrderIds.length) {
    // Revenue attribution in real time; never blocks the sync itself.
    await attributeShopOrders(shop, syncedOrderIds).catch(() => null);
  }
  await setCursor(
    getPool(),
    shop,
    kind,
    result.pageInfo.hasNextPage
      ? {
          ...cursor,
          until: until.toISOString(),
          after: result.pageInfo.endCursor,
        }
      : { completedAt: now.toISOString(), watermark: until.toISOString() },
  );
  await getPool().query(
    "UPDATE shopify_connector SET last_sync_at=now() WHERE shop_domain=$1",
    [shop],
  );
}
