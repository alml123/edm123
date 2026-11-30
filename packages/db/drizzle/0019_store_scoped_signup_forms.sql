ALTER TABLE "signup_form" ADD COLUMN "store_id" text;
--> statement-breakpoint
UPDATE "signup_form"
SET "store_id" = (SELECT id FROM "ermes_store" ORDER BY created_at ASC, id ASC LIMIT 1)
WHERE "store_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "signup_form" ALTER COLUMN "store_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "signup_form" ADD CONSTRAINT "signup_form_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."ermes_store"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "IDX_signup_form_store_id" ON "signup_form" USING btree ("store_id");
