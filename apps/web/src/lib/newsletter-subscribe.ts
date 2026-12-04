import {
  isDisposableEmail,
  isValidEmail,
  normalizeEmail,
} from "@ermes/core/validation";
import { getMessagingService, storeRow } from "@ermes/db";

import { HttpError } from "@/lib/http";
import {
  newsletterSubscribeSchema,
  type NewsletterSubscribeInput,
} from "@/lib/newsletter-schema";

export { newsletterSubscribeSchema };
export type { NewsletterSubscribeInput };

export async function subscribeToNewsletter(input: unknown) {
  const parsed = newsletterSubscribeSchema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError("Invalid subscription details", 400);
  }
  const validated = parsed.data;
  const email = normalizeEmail(validated.email);
  const firstName = validated.first_name?.trim() || undefined;
  const source = validated.source?.trim() || "popup";
  const formId = validated.form_id?.trim() || "";
  const shopDomain =
    validated.shop_domain?.trim() || validated.shop?.trim() || undefined;
  const storeId = validated.store_id?.trim() || undefined;

  if (!email) {
    throw new HttpError("Email is required", 400);
  }
  if (!isValidEmail(email, true) || isDisposableEmail(email)) {
    throw new HttpError("Please use a valid email address", 400);
  }
  if (!storeId && !shopDomain) {
    throw new HttpError("store_id or shop is required", 400);
  }

  const service = getMessagingService();
  const subscribed = await service.subscribeWithStatus(email, {
    first_name: firstName,
    properties: {
      ...(validated.consented_at
        ? { consented_at: validated.consented_at }
        : {}),
      signup_source: source,
      ...(shopDomain ? { shopify_shop: shopDomain } : {}),
    },
    source,
    ...(storeId ? { store_id: storeId } : {}),
  });
  const subscriber = subscribed.subscriber;
  const resolvedStoreId = String(subscriber.store_id);

  if (formId) {
    await service
      .incrementSignupFormCounter(formId, "submitted")
      .catch(() => undefined);
  }

  if (subscribed.welcomeEligible) {
    const brand = await service.getEmailTemplateBrandContext(resolvedStoreId);
    const store = await storeRow(resolvedStoreId).catch(() => null);
    const storeUrl =
      brand.store_url ||
      (store?.shop_domain ? `https://${store.shop_domain}` : null) ||
      process.env.STOREFRONT_URL ||
      "https://example.com";
    await service.triggerFlowsForEvent(
      "newsletter.subscribed",
      email,
      {
        email,
        care_guide_url: `${storeUrl}/pages/care-guide`,
        editorial_image_alt: "Your store collection",
        editorial_image_url: process.env.EMAIL_EDITORIAL_IMAGE_URL ?? "",
        first_name: firstName ?? "",
        shop_domain: store?.shop_domain ?? shopDomain ?? "",
        store_id: resolvedStoreId,
        store_name: brand.store_name,
        store_url: storeUrl,
        subscribed_at: subscriber.subscribed_at,
      },
      "marketing",
      `newsletter.subscribed:${String(subscriber.id)}:${String(subscriber.subscribed_at)}`,
    );
  }

  return {
    success: true,
    subscriber: {
      email: subscriber.email,
      id: subscriber.id,
      subscribed: subscriber.subscribed,
      store_id: resolvedStoreId,
    },
  };
}
