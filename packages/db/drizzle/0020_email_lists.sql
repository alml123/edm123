CREATE TABLE IF NOT EXISTS "email_list" (
  "id" text PRIMARY KEY NOT NULL,
  "store_id" text NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "status" text DEFAULT 'active' NOT NULL,
  "member_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_list_deleted_at" ON "email_list" ("deleted_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_list_status" ON "email_list" ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_list_store_id" ON "email_list" ("store_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_list_member" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "list_id" text NOT NULL,
  "subscriber_id" text NOT NULL,
  "email" text NOT NULL,
  "added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_email_list_member_list_subscriber_unique"
  ON "email_list_member" ("list_id", "subscriber_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_list_member_email" ON "email_list_member" ("email");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_list_member_list_id" ON "email_list_member" ("list_id");
