/**
 * Shopify sometimes posts to `{application_url}/api/shopify/webhooks` when
 * application_url is `…/onboarding`, producing `/onboarding/api/shopify/webhooks`.
 * Accept those deliveries with the same handler as `/api/shopify/webhooks`.
 */
export { dynamic, POST } from "@/app/api/shopify/webhooks/route";
