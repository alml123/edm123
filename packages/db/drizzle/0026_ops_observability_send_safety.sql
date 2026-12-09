-- Observability + send safety net (roadmap phase 0).
-- Additive only: new tables and nullable columns. Idempotent.
CREATE TABLE IF NOT EXISTS "ops_heartbeat" (
  "service" text PRIMARY KEY NOT NULL,
  "version" text,
  "started_at" timestamp with time zone,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "info" jsonb
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_send_counter" (
  "store_id" text NOT NULL REFERENCES "ermes_store"("id") ON DELETE CASCADE,
  "bucket" timestamp with time zone NOT NULL,
  "sent" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "store_send_counter_pkey" PRIMARY KEY ("store_id", "bucket")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ops_alert" (
  "key" text PRIMARY KEY NOT NULL,
  "severity" text NOT NULL,
  "store_id" text,
  "title" text NOT NULL,
  "detail" text,
  "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "resolved_at" timestamp with time zone,
  "notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_alert_open_idx" ON "ops_alert" ("last_seen_at") WHERE "resolved_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_campaign" ADD COLUMN IF NOT EXISTS "confirmed_recipient_count" integer;
--> statement-breakpoint
ALTER TABLE "email_campaign" ADD COLUMN IF NOT EXISTS "confirmed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "email_campaign" ADD COLUMN IF NOT EXISTS "confirmed_by" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_delivery_ledger_state_updated" ON "email_delivery_ledger" ("state", "updated_at");
