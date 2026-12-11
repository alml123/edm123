import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  getMessagingService,
  getPool,
  installationRow,
  resolveStoreId,
} from "@ermes/db";
import { normalizePopupGoal } from "@ermes/core/recommendations";
import { isDisposableEmail, isValidEmail } from "@ermes/core/validation";
import { browseIdentitySendKey, identityId, opaqueKey } from "./security.js";
import { bindCart } from "./recovery.js";
import {
  acceptEvent,
  transaction,
  stableId,
  persistEvent,
  requireConnector,
  emailOf,
  gid,
} from "./store.js";
import type { Json } from "./client.js";

export class StorefrontError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
function formToken(shop: string, id: string, version: string, expires: number) {
  return `${expires}.${opaqueKey("shopify-form", JSON.stringify([shop, id, version, expires]))}`;
}
export async function storefrontForm(shop: string) {
  await requireConnector(shop);
  const storeId = await resolveStoreId({
    shopDomain: shop,
    fallbackToPrimary: false,
  });
  const form = await getMessagingService().getActiveOverlaySignupForm(storeId);
  if (!form) return { form: null };
  return {
    form: {
      id: form.id,
      type: form.type,
      name: form.name,
      document: form.document,
      version_id: form.version_id,
      analytics_token: formToken(
        shop,
        String(form.id),
        String(form.version_id),
        Math.floor(Date.now() / 1000) + 86400,
      ),
    },
  };
}
async function validateForm(shop: string, input: Json) {
  const storeId = await resolveStoreId({
    shopDomain: shop,
    fallbackToPrimary: false,
  });
  const form = await getMessagingService().getActiveOverlaySignupForm(storeId);
  if (
    !form ||
    form.id !== input.form_id ||
    form.version_id !== input.form_version_id
  )
    throw new StorefrontError(
      "This form changed. Reload the page and try again.",
      409,
    );
  const token =
    typeof input.analytics_token === "string" ? input.analytics_token : "";
  const match = token.match(/^(\d+)\.([a-f0-9]{64})$/);
  const expected = match
    ? formToken(shop, input.form_id, input.form_version_id, Number(match[1]))
    : "";
  if (
    !match ||
    Number(match[1]) < Date.now() / 1000 ||
    token.length !== expected.length ||
    !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  )
    throw new StorefrontError(
      "Form session expired. Reload the page and try again.",
      409,
    );
  return form;
}
const submissionSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  first_name: z.string().trim().max(100).optional(),
  goal: z.string().trim().max(120).optional(),
  consent: z.literal(true),
  form_id: z.string().max(100),
  form_version_id: z.string().max(100),
  analytics_token: z.string().max(150),
  analytics_event_id: z.string().min(8).max(100),
  recovery_allowed: z.boolean().optional(),
  recovery_cart_token: z.string().max(1024).optional(),
});

function subscriberGoalProperties(
  shop: string,
  rawGoal?: string,
  previousProperties?: Record<string, unknown> | null,
) {
  const base: Record<string, unknown> = {
    ...(previousProperties ?? {}),
    shopify_shop: shop,
  };
  const goal = normalizePopupGoal(rawGoal);
  if (!goal) return base;
  const previousTags = Array.isArray(previousProperties?.tags)
    ? previousProperties.tags.map((tag) => String(tag))
    : [];
  const nextTags = [
    ...new Set([...previousTags, `goal:${goal.value}`, goal.label]),
  ];
  return {
    ...base,
    goal: goal.handle,
    goal_label: goal.label,
    goal_value: goal.value,
    goals: [goal.handle, goal.label],
    tags: nextTags,
  };
}

export async function storefrontSubscribe(shop: string, input: unknown) {
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success)
    throw new StorefrontError(
      "Enter a valid email and agree to receive marketing emails.",
    );
  const p = parsed.data;
  if (!isValidEmail(p.email, true) || isDisposableEmail(p.email))
    throw new StorefrontError("Please use a valid email address.");
  await requireConnector(shop);
  await validateForm(shop, p);
  const settings = await installationRow();
  const storeId = await resolveStoreId({
    shopDomain: shop,
    fallbackToPrimary: false,
  });
  const goal = normalizePopupGoal(p.goal);
  return transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `shopify-subscriber:${storeId}:${p.email}`,
    ]);
    const event = await db.query(
      "INSERT INTO shopify_form_event(id,form_id,event_type) VALUES($1,$2,'submitted') ON CONFLICT DO NOTHING RETURNING id",
      [stableId(shop, p.form_id, p.analytics_event_id, "submitted"), p.form_id],
    );
    if (!event.rowCount) return { success: true, already_subscribed: true };
    const previous = (
      await db.query(
        "SELECT * FROM email_subscriber WHERE store_id=$1 AND email=$2 AND deleted_at IS NULL FOR UPDATE",
        [storeId, p.email],
      )
    ).rows[0];
    const now = new Date(),
      id = previous?.id ?? `emsub_${randomUUID().replaceAll("-", "")}`;
    const welcome = !previous?.subscribed;
    const properties = subscriberGoalProperties(
      shop,
      p.goal,
      (previous?.properties as Record<string, unknown> | null) ?? null,
    );
    if (!previous)
      await db.query(
        "INSERT INTO email_subscriber(id,store_id,email,first_name,subscribed,subscribed_at,subscription_source,properties) VALUES($1,$2,$3,$4,true,$5,'storefront-form',$6)",
        [id, storeId, p.email, p.first_name ?? null, now, properties],
      );
    else {
      await db.query(
        "UPDATE email_subscriber SET subscribed=true,subscribed_at=CASE WHEN subscribed THEN subscribed_at ELSE $2 END,unsubscribed_at=NULL,first_name=COALESCE($3,first_name),properties=$4,updated_at=$2 WHERE id=$1",
        [id, now, p.first_name ?? null, properties],
      );
    }
    await db.query(
      "UPDATE message_suppression SET active=false WHERE email=$1 AND reason='unsubscribe' AND channel='email'",
      [p.email],
    );
    await db.query(
      "INSERT INTO email_consent_event(email,action,source,occurred_at,metadata,store_id) VALUES($1,'subscribed','storefront-form',$2,$3,$4)",
      [
        p.email,
        now,
        {
          form_id: p.form_id,
          form_version_id: p.form_version_id,
          ...(goal ? { goal: goal.handle, goal_label: goal.label } : {}),
        },
        storeId,
      ],
    );
    if (welcome) {
      await persistEvent(db, {
        source: "shopify",
        type: "newsletter.subscribed",
        eventId: `newsletter.subscribed:${id}:${now.toISOString()}`,
        occurredAt: now.toISOString(),
        context: { email: p.email, store_id: storeId, shopify_shop: shop },
        payload: {
          subscription_recorded: true,
          email: p.email,
          first_name: p.first_name ?? "",
          subscribed_at: now.toISOString(),
          store_id: storeId,
          store_name: settings.merchant?.storeName ?? "",
          store_url: settings.merchant?.storefrontUrl ?? `https://${shop}`,
          ...(goal
            ? {
                goal: goal.handle,
                goal_label: goal.label,
                goals: [goal.handle, goal.label],
              }
            : {}),
        },
      });
    }
    await db.query("UPDATE signup_form SET submitted=submitted+1 WHERE id=$1", [
      p.form_id,
    ]);
    const token =
      p.recovery_allowed && p.recovery_cart_token
        ? await bindCart(db, shop, p.recovery_cart_token, p.email)
        : null;
    return {
      success: true,
      already_subscribed: !welcome,
      ...(token ? { recovery_identity_token: token } : {}),
    };
  });
}
const eventSchema = z.object({
  form_id: z.string().max(100),
  form_version_id: z.string().max(100),
  analytics_token: z.string().max(150),
  event_id: z.string().min(8).max(100),
  event_type: z.enum([
    "viewed",
    "eligible",
    "clicked",
    "dismissed",
    "validation_failed",
    "submit_failed",
  ]),
  analytics_allowed: z.boolean(),
});
export async function storefrontEvent(shop: string, input: unknown) {
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) throw new StorefrontError("Invalid form event");
  const p = parsed.data;
  if (!p.analytics_allowed || p.event_type !== "viewed")
    return { success: true };
  await requireConnector(shop);
  await validateForm(shop, p);
  await transaction(async (db) => {
    const inserted = await db.query(
      "INSERT INTO shopify_form_event(id,form_id,event_type) VALUES($1,$2,'viewed') ON CONFLICT DO NOTHING RETURNING id",
      [stableId(shop, p.form_id, p.event_id, "viewed"), p.form_id],
    );
    if (inserted.rowCount)
      await db.query(
        "UPDATE signup_form SET impressions=impressions+1 WHERE id=$1",
        [p.form_id],
      );
  });
  return { success: true };
}

const productViewedSchema = z.object({
  /** Ignored: a raw address from the storefront is never trusted. */
  email: z.string().max(320).optional(),
  event_id: z.string().min(8).max(120).optional(),
  identity_token: z.string().max(150).optional(),
  /** `ermes_id` captured from an email click (see browseIdentityToken). */
  click_token: z.string().max(400).optional(),
  product_id: z.union([z.string().min(1).max(120), z.number()]),
  product_title: z.string().max(500).optional(),
  variant_id: z.union([z.string().max(120), z.number()]).optional(),
  occurred_at: z.string().datetime({ offset: true }).optional(),
});

type ProductViewIdentity = {
  /** Shopify customer id the app proxy signed (`logged_in_customer_id`). */
  loggedInCustomerId?: string | null;
  /** Looks the logged-in customer up in Shopify (tests inject a stub). */
  lookupCustomer?: (customerId: string) => Promise<Json | null | undefined>;
};

/**
 * Who is viewing, from server-verifiable sources only, in priority order:
 * logged-in Shopify customer (subscribed), cart-recovery identity token,
 * email-click browse identity. Returns null for anonymous visitors.
 */
async function resolveProductViewer(
  shop: string,
  data: z.infer<typeof productViewedSchema>,
  identity: ProductViewIdentity,
) {
  const loggedIn = /^\d+$/.test(identity.loggedInCustomerId ?? "")
    ? gid("Customer", identity.loggedInCustomerId)
    : null;
  if (loggedIn && identity.lookupCustomer) {
    const customer = await identity.lookupCustomer(loggedIn).catch(() => null);
    const email =
      customer?.defaultEmailAddress?.marketingState === "SUBSCRIBED"
        ? emailOf(customer.defaultEmailAddress.emailAddress)
        : null;
    if (email) return { email, via: "customer" };
  }
  const recoveryId = identityId(data.identity_token);
  if (recoveryId) {
    const row = (
      await getPool().query(
        "SELECT email FROM shopify_recovery WHERE id=$1 AND shop_domain=$2",
        [recoveryId, shop],
      )
    ).rows[0];
    const email = emailOf(row?.email);
    if (email) return { email, via: "cart" };
  }
  const sendKey = browseIdentitySendKey(data.click_token);
  if (sendKey) {
    const attribution = await getMessagingService()
      .resolveEmailSendAttribution({ idempotencyKey: sendKey })
      .catch(() => null);
    const email = emailOf(attribution?.subscriber_email);
    if (email) return { email, via: "email_click" };
  }
  return null;
}

/** Product details from the synced catalog, so emails never trust page data. */
async function cachedProduct(shop: string, productId: string) {
  const row = (
    await getPool().query(
      "SELECT payload FROM shopify_object WHERE shop_domain=$1 AND kind='product' AND external_id=$2",
      [shop, productId],
    )
  ).rows[0];
  return (row?.payload ?? null) as Json | null;
}

/** Ingest browse/product-view events for browse-abandonment flows. */
export async function storefrontProductViewed(
  shop: string,
  input: unknown,
  identity: ProductViewIdentity = {},
) {
  const parsed = productViewedSchema.safeParse(input);
  if (!parsed.success) throw new StorefrontError("Invalid product view event");
  await requireConnector(shop);
  const productId = gid("Product", parsed.data.product_id);
  if (!productId) throw new StorefrontError("Invalid product view event");
  const viewer = await resolveProductViewer(shop, parsed.data, identity);
  if (!viewer) return { success: true, accepted: false };
  const email = viewer.email;
  const storeId = await resolveStoreId({
    shopDomain: shop,
    fallbackToPrimary: false,
  });
  // Only people on this store's own list feed its browse flows (isolation).
  const subscriber = (
    await getMessagingService().listEmailSubscribers({
      email,
      store_id: storeId,
    })
  )[0];
  if (!subscriber || subscriber.subscribed !== true)
    return { success: true, accepted: false };
  const product = await cachedProduct(shop, productId);
  if (product && product.status && product.status !== "ACTIVE")
    return { success: true, accepted: false };
  const variantGid =
    parsed.data.variant_id == null
      ? null
      : gid("ProductVariant", parsed.data.variant_id);
  const variant = Array.isArray(product?.variants)
    ? ((product.variants as Json[]).find((v) => v?.id === variantGid) ??
      (product.variants as Json[])[0])
    : null;
  const title = String(product?.title ?? parsed.data.product_title ?? "").slice(
    0,
    500,
  );
  const image =
    variant?.media?.nodes?.[0]?.preview?.image ??
    product?.featuredMedia?.preview?.image;
  const productUrl =
    typeof product?.onlineStoreUrl === "string" ? product.onlineStoreUrl : null;
  const price = variant?.price != null ? String(variant.price) : null;
  const occurredAt = parsed.data.occurred_at ?? new Date().toISOString();
  // One event per person, product and hour: re-views inside the hour dedupe.
  const eventId = `product.viewed:shopify:${stableId(shop, email, productId, occurredAt.slice(0, 13))}`;
  const item = {
    title,
    product_title: title,
    product_id: productId,
    product_handle: product?.handle ?? null,
    product_url: productUrl,
    thumbnail: image?.url ?? null,
    image_url: image?.url ?? null,
    image_alt: image?.altText ?? title,
    price,
    variant_id: variantGid,
    quantity: 1,
  };
  await acceptEvent({
    context: { email },
    eventId,
    occurredAt,
    payload: {
      email,
      product_id: productId,
      product_title: title || null,
      product_handle: product?.handle ?? null,
      handle: product?.handle ?? null,
      product_url: productUrl,
      product_image_url: image?.url ?? null,
      product_image_alt: image?.altText ?? title,
      product_price: price,
      items: [item],
      identified_via: viewer.via,
      shop_domain: shop,
      variant_id: variantGid,
    },
    source: "shopify",
    type: "product.viewed",
  });
  return { success: true, accepted: true };
}
