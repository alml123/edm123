-- Guarantee at least one store exists so NOT NULL backfills succeed on empty installs.
INSERT INTO "ermes_store" ("id", "name")
SELECT 'store_legacy_primary', 'Primary store'
WHERE NOT EXISTS (SELECT 1 FROM "ermes_store");
--> statement-breakpoint
ALTER TABLE "email_subscriber" ADD COLUMN "store_id" text;
--> statement-breakpoint
ALTER TABLE "email_campaign" ADD COLUMN "store_id" text;
--> statement-breakpoint
ALTER TABLE "email_flow" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "email_subscriber" AS s
SET "store_id" = COALESCE(
	(
		SELECT st.id
		FROM "ermes_store" AS st
		WHERE st.shop_domain = NULLIF(s.properties->>'shopify_shop', '')
		LIMIT 1
	),
	(SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
)
WHERE "store_id" IS NULL;
--> statement-breakpoint
UPDATE "email_campaign"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
UPDATE "email_flow"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_subscriber" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_campaign" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_flow" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_subscriber" ADD CONSTRAINT "email_subscriber_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "email_campaign" ADD CONSTRAINT "email_campaign_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "email_flow" ADD CONSTRAINT "email_flow_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
DROP INDEX IF EXISTS "IDX_email_subscriber_email_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "IDX_email_subscriber_store_email_unique" ON "email_subscriber" USING btree ("store_id","email") WHERE "deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "IDX_email_subscriber_store_id" ON "email_subscriber" USING btree ("store_id");
--> statement-breakpoint
CREATE INDEX "IDX_email_campaign_store_id" ON "email_campaign" USING btree ("store_id");
--> statement-breakpoint
CREATE INDEX "IDX_email_flow_store_id" ON "email_flow" USING btree ("store_id");
--> statement-breakpoint
CREATE INDEX "IDX_email_flow_store_status_trigger" ON "email_flow" USING btree ("store_id","status","trigger_event");
