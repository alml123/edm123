-- Hard-isolate suppressions, consent, smart-sending, and preference links by store.
ALTER TABLE "message_suppression" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "message_suppression" AS m
SET "store_id" = (
	SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1
)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "message_suppression" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "message_suppression" ADD CONSTRAINT "message_suppression_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
DROP INDEX IF EXISTS "message_suppression_email_channel_reason_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX "message_suppression_store_email_channel_reason_idx" ON "message_suppression" USING btree ("store_id","email","channel","reason");
--> statement-breakpoint
CREATE INDEX "message_suppression_store_id_idx" ON "message_suppression" USING btree ("store_id");
--> statement-breakpoint
ALTER TABLE "email_consent_event" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "email_consent_event" AS e
SET "store_id" = COALESCE(
	(
		SELECT s.store_id
		FROM "email_subscriber" AS s
		WHERE s.email = e.email AND s.deleted_at IS NULL
		ORDER BY s.created_at ASC
		LIMIT 1
	),
	(SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_consent_event" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_consent_event" ADD CONSTRAINT "email_consent_event_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "IDX_email_consent_event_store_id" ON "email_consent_event" USING btree ("store_id");
--> statement-breakpoint
ALTER TABLE "email_marketing_send_state" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "email_marketing_send_state"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_marketing_send_state" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_marketing_send_state" DROP CONSTRAINT IF EXISTS "email_marketing_send_state_pkey";
--> statement-breakpoint
ALTER TABLE "email_marketing_send_state" ADD CONSTRAINT "email_marketing_send_state_pkey" PRIMARY KEY ("store_id","email");
--> statement-breakpoint
ALTER TABLE "email_marketing_send_state" ADD CONSTRAINT "email_marketing_send_state_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "IDX_email_marketing_send_state_store_id" ON "email_marketing_send_state" USING btree ("store_id");
--> statement-breakpoint
ALTER TABLE "email_preference_link" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "email_preference_link"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_preference_link" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_preference_link" ADD CONSTRAINT "email_preference_link_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "IDX_email_preference_link_store_id" ON "email_preference_link" USING btree ("store_id");
