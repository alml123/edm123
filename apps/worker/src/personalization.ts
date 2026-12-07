import { getPool } from "@ermes/db";
import {
  collectPurchasedHandles,
  collectPurchasedSkus,
  emptySignals,
  productHandleFromUrl,
  recommendCollectionsForMode,
  signalsFromTags,
  type CatalogCollection,
  type PersonalizationMode,
  type PersonalizationSignals,
  type RecommendationProduct,
  COLLECTION_WHY,
  WELCOME_DEFAULT_HANDLES,
  WINBACK_DEFAULT_HANDLES,
} from "@ermes/core";
import { shopifyClientForStore } from "@ermes/shopify";

type Json = Record<string, unknown>;

type StorefrontMarket = {
  storeId: string;
  domain: string;
  currencyPrefix: string;
  currency: string;
};

const AML_MARKETS: Record<string, StorefrontMarket> = {
  store_legacy_primary: {
    storeId: "store_legacy_primary",
    domain: "https://alphamenslab.co.nz",
    currencyPrefix: "NZ$",
    currency: "NZD",
  },
  store_9ed8cf180f344320b8366d1f5a4dfb46: {
    storeId: "store_9ed8cf180f344320b8366d1f5a4dfb46",
    domain: "https://alphamenslab.com.au",
    currencyPrefix: "A$",
    currency: "AUD",
  },
};

const CATALOG_CACHE = new Map<
  string,
  { expiresAt: number; collections: CatalogCollection[] }
>();
const CATALOG_TTL_MS = 15 * 60 * 1000;

function asRecord(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function needsPersonalization(templateHtml: string, templateText?: string) {
  const blob = `${templateHtml}\n${templateText ?? ""}`;
  return (
    blob.includes("recommended_collections") || blob.includes("{{#each items}}")
  );
}

function detectMode(
  context: Json,
  templateHtml: string,
): PersonalizationMode | null {
  const trigger = String(context.__trigger_event ?? "");
  if (trigger === "customer.inactive") return "winback";
  if (trigger === "newsletter.subscribed") return "welcome";
  if (/win-?back/i.test(String(context.__template_name ?? "")))
    return "winback";
  if (/welcome/i.test(String(context.__template_name ?? ""))) return "welcome";
  // Template shape fallback: win-back hybrid uses both items + collections
  if (
    templateHtml.includes("recommended_collections") &&
    templateHtml.includes("{{#each items}}")
  ) {
    return "winback";
  }
  if (templateHtml.includes("recommended_collections")) return "welcome";
  return null;
}

function mapLineItem(raw: Json, currencyFallback: string) {
  const variant = asRecord(raw.variant);
  const product = asRecord(variant.product);
  const featured = asRecord(asRecord(product.featuredMedia).preview);
  const image = asRecord(featured.image);
  const variantImage = asRecord(variant.image);
  const unit = asRecord(asRecord(raw.originalUnitPriceSet).shopMoney);
  const line = asRecord(asRecord(raw.discountedTotalSet).shopMoney);
  const handle =
    typeof product.handle === "string"
      ? product.handle
      : productHandleFromUrl(
          typeof product.onlineStoreUrl === "string"
            ? product.onlineStoreUrl
            : null,
        );
  const thumbnail =
    (typeof variantImage.url === "string" && variantImage.url) ||
    (typeof image.url === "string" && image.url) ||
    "";
  return {
    title: String(raw.title ?? product.title ?? "Product"),
    variant_title:
      typeof variant.title === "string" && variant.title !== "Default Title"
        ? variant.title
        : undefined,
    quantity: Number(raw.quantity ?? 1) || 1,
    sku: typeof raw.sku === "string" ? raw.sku : undefined,
    handle: handle ?? undefined,
    product_url:
      (typeof product.onlineStoreUrl === "string" && product.onlineStoreUrl) ||
      undefined,
    thumbnail: thumbnail || undefined,
    image_alt:
      (typeof variantImage.altText === "string" && variantImage.altText) ||
      (typeof image.altText === "string" && image.altText) ||
      String(raw.title ?? product.title ?? "Product"),
    unit_price: String(unit.amount ?? "0"),
    line_price: String(line.amount ?? unit.amount ?? "0"),
    currency: String(unit.currencyCode ?? currencyFallback),
    product_id: typeof product.id === "string" ? product.id : undefined,
    variant_id: typeof variant.id === "string" ? variant.id : undefined,
  };
}

async function lastOrderItemsFromCommerceEvent(
  email: string,
  shopDomain?: string,
) {
  const pool = getPool();
  const { rows } = await pool.query(
    `
    SELECT payload
    FROM commerce_event
    WHERE event_type = 'order.placed'
      AND (
        lower(coalesce(payload->'context'->>'email','')) = lower($1)
        OR lower(coalesce(payload->'payload'->>'email','')) = lower($1)
        OR lower(coalesce(payload->'payload'->>'customer_email','')) = lower($1)
      )
      AND (
        $2::text IS NULL
        OR coalesce(payload->'context'->>'shop_domain','') = $2
        OR coalesce(payload->'payload'->>'shop_domain','') = $2
      )
    ORDER BY coalesce(received_at, processed_at) DESC NULLS LAST
    LIMIT 1
    `,
    [email, shopDomain ?? null],
  );
  if (!rows[0]) return null;
  const envelope = asRecord(rows[0].payload);
  const payload = asRecord(envelope.payload);
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return null;
  return items.map((item) => {
    const row = asRecord(item);
    return {
      title: String(row.title ?? "Product"),
      variant_title:
        typeof row.variant_title === "string" ? row.variant_title : undefined,
      quantity: Number(row.quantity ?? 1) || 1,
      sku: typeof row.sku === "string" ? row.sku : undefined,
      handle:
        productHandleFromUrl(
          typeof row.product_url === "string" ? row.product_url : null,
        ) ?? undefined,
      product_url:
        typeof row.product_url === "string" ? row.product_url : undefined,
      thumbnail: typeof row.thumbnail === "string" ? row.thumbnail : undefined,
      image_alt:
        typeof row.image_alt === "string"
          ? row.image_alt
          : String(row.title ?? "Product"),
      unit_price: String(row.unit_price ?? "0"),
      line_price: String(row.line_price ?? row.unit_price ?? "0"),
      product_id:
        typeof row.product_id === "string" ? row.product_id : undefined,
      variant_id:
        typeof row.variant_id === "string" ? row.variant_id : undefined,
    };
  });
}

async function lastOrderItemsFromShopify(
  storeId: string,
  email: string,
  currency: string,
) {
  const client = await shopifyClientForStore(storeId);
  const data = await client.graphql(
    `query ErmesLastOrder($q:String!){
      customers(first:1, query:$q){
        nodes {
          lastOrder {
            name
            createdAt
            lineItems(first:20){
              nodes {
                title quantity sku
                variant {
                  id sku title
                  image { url altText }
                  product {
                    id title handle onlineStoreUrl
                    featuredMedia { preview { image { url altText } } }
                  }
                }
                originalUnitPriceSet { shopMoney { amount currencyCode } }
                discountedTotalSet { shopMoney { amount currencyCode } }
              }
            }
          }
        }
      }
    }`,
    { q: `email:${email}` },
  );
  const customer = data?.customers?.nodes?.[0];
  const nodes = customer?.lastOrder?.lineItems?.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  return nodes.map((node: Json) => {
    const mapped = mapLineItem(node, currency);
    if (mapped.handle && !mapped.product_url) {
      // filled below by caller if market domain known
    }
    return mapped;
  });
}

async function browsedHandlesFromEvents(email: string, shopDomain?: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `
    SELECT payload
    FROM commerce_event
    WHERE event_type = 'product.viewed'
      AND (
        lower(coalesce(payload->'context'->>'email','')) = lower($1)
        OR lower(coalesce(payload->'payload'->>'email','')) = lower($1)
      )
      AND (
        $2::text IS NULL
        OR coalesce(payload->'context'->>'shop_domain','') = $2
        OR coalesce(payload->'payload'->>'shop_domain','') = $2
      )
    ORDER BY coalesce(received_at, processed_at) DESC NULLS LAST
    LIMIT 12
    `,
    [email, shopDomain ?? null],
  );
  const handles: string[] = [];
  for (const row of rows) {
    const envelope = asRecord(row.payload);
    const payload = asRecord(envelope.payload);
    const title = String(payload.product_title ?? "");
    // Prefer explicit handle if ever present; else skip opaque numeric ids
    if (typeof payload.handle === "string") {
      handles.push(payload.handle.toLowerCase());
      continue;
    }
    // No handle on AML/Matcha pixel payloads today — keep empty unless URL present
    const fromUrl = productHandleFromUrl(
      typeof payload.product_url === "string" ? payload.product_url : null,
    );
    if (fromUrl) handles.push(fromUrl);
    void title;
  }
  return [...new Set(handles)];
}

async function loadSubscriberSignals(storeId: string, email: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `
    SELECT properties
    FROM email_subscriber
    WHERE store_id = $1 AND lower(email) = lower($2) AND deleted_at IS NULL
    LIMIT 1
    `,
    [storeId, email],
  );
  const properties = asRecord(rows[0]?.properties);
  return {
    tags: signalsFromTags(properties.tags),
    goals: Array.isArray(properties.goals)
      ? properties.goals.map((g) => String(g))
      : typeof properties.goal === "string"
        ? [properties.goal]
        : [],
  };
}

async function fetchStorefrontCatalog(
  market: StorefrontMarket,
): Promise<CatalogCollection[]> {
  const cached = CATALOG_CACHE.get(market.storeId);
  if (cached && cached.expiresAt > Date.now()) return cached.collections;

  const host = market.domain.replace("https://", "");
  const listRes = await fetch(`https://${host}/collections.json?limit=50`, {
    signal: AbortSignal.timeout(12_000),
  });
  if (!listRes.ok) {
    throw new Error(`collections.json ${host} → ${listRes.status}`);
  }
  const listJson = (await listRes.json()) as {
    collections?: Array<{ handle: string; title: string }>;
  };
  const wanted = new Set<string>([
    ...WELCOME_DEFAULT_HANDLES,
    ...WINBACK_DEFAULT_HANDLES,
    "mens-vitality",
  ]);
  const collections: CatalogCollection[] = [];
  for (const entry of listJson.collections ?? []) {
    if (!wanted.has(entry.handle)) continue;
    const why = COLLECTION_WHY[entry.handle];
    if (!why) continue;
    const prodRes = await fetch(
      `https://${host}/collections/${entry.handle}/products.json?limit=12`,
      { signal: AbortSignal.timeout(12_000) },
    );
    if (!prodRes.ok) continue;
    const prodJson = (await prodRes.json()) as {
      products?: Array<{
        title: string;
        handle: string;
        images?: Array<{ src?: string }>;
        variants?: Array<{ price?: string }>;
      }>;
    };
    const products: RecommendationProduct[] = (prodJson.products ?? [])
      .filter(
        (p) =>
          p.handle && p.title && p.images?.[0]?.src && p.variants?.[0]?.price,
      )
      .slice(0, 4)
      .map((p) => ({
        title: p.title,
        handle: p.handle,
        url: `${market.domain}/products/${p.handle}`,
        image: p.images![0]!.src!,
        priceLabel: `From ${market.currencyPrefix}${p.variants![0]!.price}`,
      }));
    if (products.length < 1) continue;
    collections.push({
      handle: entry.handle,
      title: entry.title,
      why,
      url: `${market.domain}/collections/${entry.handle}`,
      products,
    });
  }

  CATALOG_CACHE.set(market.storeId, {
    expiresAt: Date.now() + CATALOG_TTL_MS,
    collections,
  });
  return collections;
}

function existingItems(context: Json) {
  return Array.isArray(context.items) ? (context.items as Json[]) : [];
}

/**
 * Send-time enrichment for Welcome / Win-back templates that reference
 * `recommended_collections` (and optionally need last-order `items`).
 * No-ops for cart/checkout/FP/RP and for non-AML stores.
 */
export async function enrichPersonalizationContext(input: {
  context: Record<string, unknown>;
  templateHtml: string;
  templateText?: string | null;
  subscriberEmail: string;
  storeId?: string | null;
  logger?: { warn: (obj: unknown, msg?: string) => void };
}): Promise<Record<string, unknown>> {
  const context = { ...input.context };
  if (
    !needsPersonalization(input.templateHtml, input.templateText ?? undefined)
  ) {
    return context;
  }

  const storeId =
    (typeof input.storeId === "string" && input.storeId) ||
    (typeof context.store_id === "string" && context.store_id) ||
    (typeof context.storeId === "string" && context.storeId) ||
    "";
  const market = AML_MARKETS[storeId];
  if (!market) {
    // Keep Matchá / other stores untouched.
    return context;
  }

  const mode = detectMode(context, input.templateHtml);
  if (!mode) return context;

  const shopDomain =
    (typeof context.shop_domain === "string" && context.shop_domain) ||
    (typeof context.shopify_shop === "string" && context.shopify_shop) ||
    undefined;

  let items = existingItems(context);
  if (mode === "winback" && items.length === 0) {
    try {
      const fromEvent = await lastOrderItemsFromCommerceEvent(
        input.subscriberEmail,
        shopDomain,
      );
      if (fromEvent?.length) {
        items = fromEvent;
      } else {
        const fromShopify = await lastOrderItemsFromShopify(
          storeId,
          input.subscriberEmail,
          market.currency,
        );
        if (fromShopify?.length) {
          items = fromShopify.map((item) => ({
            ...item,
            product_url:
              item.product_url ||
              (item.handle
                ? `${market.domain}/products/${item.handle}`
                : undefined),
          }));
        }
      }
    } catch (error) {
      input.logger?.warn(
        { err: error, email: input.subscriberEmail, storeId },
        "personalization last-order lookup failed",
      );
    }
    if (items.length > 0) {
      context.items = items;
      if (!context.currency) context.currency = market.currency;
    }
  }

  const subscriber = await loadSubscriberSignals(
    storeId,
    input.subscriberEmail,
  ).catch(() => ({ tags: [] as string[], goals: [] as string[] }));
  const browsed = await browsedHandlesFromEvents(
    input.subscriberEmail,
    shopDomain,
  ).catch(() => [] as string[]);

  const purchasedHandles = collectPurchasedHandles(
    items.map((item) => ({
      handle: typeof item.handle === "string" ? item.handle : undefined,
      product_url:
        typeof item.product_url === "string" ? item.product_url : undefined,
      sku: typeof item.sku === "string" ? item.sku : undefined,
      title: typeof item.title === "string" ? item.title : undefined,
    })),
  );
  const purchasedSkus = collectPurchasedSkus(
    items.map((item) => ({
      sku: typeof item.sku === "string" ? item.sku : undefined,
    })),
  );

  const signals: PersonalizationSignals = {
    ...emptySignals(),
    purchasedHandles,
    purchasedSkus,
    browsedHandles: browsed,
    tags: subscriber.tags,
    goals: subscriber.goals,
  };

  try {
    const catalog = await fetchStorefrontCatalog(market);
    const recommended = recommendCollectionsForMode(mode, catalog, signals);
    context.recommended_collections = recommended;
    context.__personalization = {
      mode,
      purchasedHandles,
      browsedHandles: browsed,
      collectionHandles: recommended.map((c) => c.handle),
      source:
        mode === "winback"
          ? items.length
            ? "last_order+affinity"
            : "goal_fallback"
          : browsed.length ||
              subscriber.tags.some((t) => !/^klaviyo:/i.test(t)) ||
              subscriber.goals.length
            ? "signals"
            : "goal_defaults",
    };
  } catch (error) {
    input.logger?.warn(
      { err: error, storeId },
      "personalization catalog enrichment failed",
    );
  }

  return context;
}
