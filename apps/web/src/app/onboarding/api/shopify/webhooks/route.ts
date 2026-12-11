// Shopify resolves a relative webhook `uri` ("/api/shopify/webhooks") in
// shopify.app.toml against `application_url`, which is ".../onboarding".
// Live app configs therefore deliver to /onboarding/api/shopify/webhooks.
// Serve that path with the same verified handler so no event is dropped.
export { POST } from "@/app/api/shopify/webhooks/route";
export const dynamic = "force-dynamic";
