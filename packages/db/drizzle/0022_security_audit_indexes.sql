-- Hot-path indexes identified by security audit (webhook drain, recovery dispatch, suppressions, subscriber email lookup).
-- All statements are idempotent (IF NOT EXISTS).
CREATE INDEX IF NOT EXISTS "IDX_email_subscriber_email" ON "email_subscriber" USING btree ("email");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "message_suppression_store_email_active_idx" ON "message_suppression" USING btree ("store_id","email","active");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shopify_webhook_shop_state_ready" ON "shopify_webhook" USING btree ("shop_domain","state","next_attempt_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shopify_recovery_dispatch" ON "shopify_recovery" USING btree ("shop_domain","state","emitted_at","next_attempt_at");
