-- Discount-code fallback attribution. An order with no qualifying human click
-- is still credited to an email when it redeemed a code that email carried
-- (a static code printed in the template, or a unique code Ermes generated
-- for that flow run), sent to the same person by the same store within the
-- attribution window. Such rows have model = 'discount_code' and no click.
-- Additive only, idempotent.
ALTER TABLE "email_attribution" ALTER COLUMN "click_event_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_attribution" ALTER COLUMN "clicked_at" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_attribution" ADD COLUMN IF NOT EXISTS "discount_code" text;
--> statement-breakpoint
ALTER TABLE "email_attribution" ADD COLUMN IF NOT EXISTS "email_sent_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_event_sent_lookup" ON "email_event" ("subscriber_email", "created_at") WHERE "event_type" = 'sent' AND "deleted_at" IS NULL;
