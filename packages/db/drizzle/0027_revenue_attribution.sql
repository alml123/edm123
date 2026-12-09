-- Revenue attribution (roadmap item 2): one row per Shopify order that a
-- human email click led to. Last human click within the window wins.
-- Additive only, idempotent. Store isolation: store_id is required and the
-- clicked email's campaign/flow must belong to the same store (enforced in
-- code at write time; this table never mixes stores).
CREATE TABLE IF NOT EXISTS "email_attribution" (
  "store_id" text NOT NULL REFERENCES "ermes_store"("id") ON DELETE CASCADE,
  "order_id" text NOT NULL,
  "order_name" text,
  "order_created_at" timestamp with time zone NOT NULL,
  "revenue" numeric(14, 2) NOT NULL,
  "currency" text,
  "customer_email" text NOT NULL,
  "click_event_id" text NOT NULL,
  "clicked_at" timestamp with time zone NOT NULL,
  "click_url" text,
  "message_id" text,
  "campaign_id" text,
  "flow_id" text,
  "flow_run_id" text,
  "flow_step_key" text,
  "template_id" text,
  "model" text DEFAULT 'last_human_click' NOT NULL,
  "window_days" integer NOT NULL,
  "computed_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "email_attribution_pkey" PRIMARY KEY ("store_id", "order_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_attribution_store_order_at_idx" ON "email_attribution" ("store_id", "order_created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_attribution_campaign_idx" ON "email_attribution" ("campaign_id") WHERE "campaign_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_attribution_flow_idx" ON "email_attribution" ("flow_id") WHERE "flow_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_event_click_lookup" ON "email_event" ("subscriber_email", "created_at") WHERE "event_type" = 'clicked' AND "deleted_at" IS NULL;
