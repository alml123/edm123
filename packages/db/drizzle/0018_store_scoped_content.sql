ALTER TABLE "email_segment" ADD COLUMN "store_id" text;
--> statement-breakpoint
ALTER TABLE "email_template" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "email_segment"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
UPDATE "email_template"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_segment" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_template" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_segment" ADD CONSTRAINT "email_segment_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "email_template" ADD CONSTRAINT "email_template_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "IDX_email_segment_store_id" ON "email_segment" USING btree ("store_id");
--> statement-breakpoint
CREATE INDEX "IDX_email_template_store_id" ON "email_template" USING btree ("store_id");
