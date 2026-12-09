import { installationRow, resolveStoreId } from "@ermes/db";
import { normalizePopupGoal } from "@ermes/core/recommendations";
import {
  isDisposableEmail,
  isValidEmail,
  normalizeEmail,
} from "@ermes/core/validation";
import { getMessagingService } from "@ermes/db";

import { HttpError } from "@/lib/http";
import {
  newsletterSubscribeSchema,
  type NewsletterSubscribeInput,
} from "@/lib/newsletter-schema";

export { newsletterSubscribeSchema };
export type { NewsletterSubscribeInput };

function goalProperties(rawGoal: string | undefined) {
  const normalized = normalizePopupGoal(rawGoal);
  if (!normalized) return {};
  return {
    goal: normalized.handle,
    goal_label: normalized.label,
    goal_value: normalized.value,
    goals: [normalized.handle, normalized.label],
    tags: [`goal:${normalized.value}`, normalized.label],
  };
}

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
  const shop = validated.shop?.trim() || undefined;

  if (!email) {
    throw new HttpError("Email is required", 400);
  }
  if (!isValidEmail(email, true) || isDisposableEmail(email)) {
    throw new HttpError("Please use a valid email address", 400);
  }

  const service = getMessagingService();
  // Hard store isolation: the store comes from the shop domain or the signup
  // form the visitor submitted. A request naming neither is rejected; it is
  // never filed under a default store.
  const formStoreId = formId
    ? await service
        .retrieveSignupForm(formId)
        .then((form) =>
          typeof form?.store_id === "string" ? form.store_id : undefined,
        )
        .catch(() => undefined)
    : undefined;
  if (!shop && !formStoreId) {
    console.warn(
      "[store-isolation] rejected newsletter signup without shop or form",
      { source },
    );
    throw new HttpError("shop or form_id is required", 400);
  }
  const storeId = await resolveStoreId({
    storeId: formStoreId,
    shopDomain: shop,
    fallbackToPrimary: false,
  });

  const subscribed = await service.subscribeWithStatus(email, {
    first_name: firstName,
    store_id: storeId,
    properties: {
      ...(validated.consented_at
        ? { consented_at: validated.consented_at }
        : {}),
      signup_source: source,
      ...(shop ? { shopify_shop: shop } : {}),
      ...goalProperties(validated.goal),
    },
    source,
  });
  const subscriber = subscribed.subscriber;
  const subscriberStoreId =
    typeof subscriber.store_id === "string"
      ? subscriber.store_id
      : typeof subscriber.storeId === "string"
        ? subscriber.storeId
        : storeId;

  if (formId) {
    await service
      .incrementSignupFormCounter(formId, "submitted")
      .catch(() => undefined);
  }

  if (subscribed.welcomeEligible) {
    const runtime = await service.getRuntimeSettings();
    const storeUrl =
      (await installationRow()).merchant?.storefrontUrl ??
      process.env.STOREFRONT_URL ??
      "https://example.com";
    const goal = normalizePopupGoal(validated.goal);
    await service.triggerFlowsForEvent(
      "newsletter.subscribed",
      email,
      {
        email,
        care_guide_url: `${storeUrl}/pages/care-guide`,
        editorial_image_alt: "Your store collection",
        editorial_image_url: process.env.EMAIL_EDITORIAL_IMAGE_URL ?? "",
        first_name: firstName ?? "",
        store_name: runtime.emailSenderName,
        store_url: storeUrl,
        store_id: subscriberStoreId,
        subscribed_at: subscriber.subscribed_at,
        ...(shop ? { shopify_shop: shop } : {}),
        ...(goal
          ? {
              goal: goal.handle,
              goal_label: goal.label,
              goals: [goal.handle, goal.label],
            }
          : {}),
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
      subscribed_at: subscriber.subscribed_at,
      store_id: subscriberStoreId,
    },
    welcome_eligible: subscribed.welcomeEligible,
  };
}
