-- Hard store isolation at the database layer.
-- 1. Every flow run carries its flow's store_id, and a trigger rejects any run
--    whose store differs from its flow's store (no cross-store flow runs).
-- 2. Every new commerce event must name its store (CHECK, enforced for new rows;
--    legacy rows that could not be attributed stay NULL and are never matched).
-- Existing rows are only backfilled; nothing is deleted or rewritten.
ALTER TABLE "email_flow_run" ADD COLUMN IF NOT EXISTS "store_id" text;
--> statement-breakpoint
UPDATE "email_flow_run" AS r
   SET "store_id" = f."store_id"
  FROM "email_flow" AS f
 WHERE f."id" = r."flow_id"
   AND r."store_id" IS NULL;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "email_flow_run"
    ADD CONSTRAINT "email_flow_run_store_id_ermes_store_id_fk"
    FOREIGN KEY ("store_id") REFERENCES "ermes_store"("id") ON DELETE restrict;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_email_flow_run_store_id" ON "email_flow_run" ("store_id");
--> statement-breakpoint
-- Column-level NOT NULL when every legacy run could be attributed; the insert
-- trigger below guarantees it for all new runs either way.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "email_flow_run" WHERE "store_id" IS NULL) THEN
    ALTER TABLE "email_flow_run" ALTER COLUMN "store_id" SET NOT NULL;
  END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "ermes_enforce_flow_run_store"() RETURNS trigger AS $$
DECLARE
  flow_store text;
BEGIN
  SELECT "store_id" INTO flow_store FROM "email_flow" WHERE "id" = NEW."flow_id";
  IF flow_store IS NULL THEN
    RAISE EXCEPTION 'email_flow_run %: flow % has no store (hard store isolation)',
      NEW."id", NEW."flow_id" USING ERRCODE = '23514';
  END IF;
  IF NEW."store_id" IS NULL THEN
    NEW."store_id" := flow_store;
  ELSIF NEW."store_id" <> flow_store THEN
    RAISE EXCEPTION 'email_flow_run %: store % does not match flow % store % (hard store isolation)',
      NEW."id", NEW."store_id", NEW."flow_id", flow_store USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "email_flow_run_store_guard" ON "email_flow_run";
--> statement-breakpoint
CREATE TRIGGER "email_flow_run_store_guard"
  BEFORE INSERT OR UPDATE OF "flow_id", "store_id" ON "email_flow_run"
  FOR EACH ROW EXECUTE FUNCTION "ermes_enforce_flow_run_store"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "ermes_lock_flow_store"() RETURNS trigger AS $$
BEGIN
  IF NEW."store_id" IS DISTINCT FROM OLD."store_id"
     AND EXISTS (SELECT 1 FROM "email_flow_run" WHERE "flow_id" = OLD."id") THEN
    RAISE EXCEPTION 'email_flow %: cannot move a flow with runs to another store (hard store isolation)',
      OLD."id" USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "email_flow_store_lock" ON "email_flow";
--> statement-breakpoint
CREATE TRIGGER "email_flow_store_lock"
  BEFORE UPDATE OF "store_id" ON "email_flow"
  FOR EACH ROW EXECUTE FUNCTION "ermes_lock_flow_store"();
--> statement-breakpoint
ALTER TABLE "commerce_event" ADD COLUMN IF NOT EXISTS "store_id" text;
--> statement-breakpoint
WITH signals AS (
  SELECT e."id", s."id" AS store_id
    FROM "commerce_event" e
    JOIN "ermes_store" s
      ON s."id" IN (
           e."payload"->'context'->>'store_id',
           e."payload"->'payload'->>'store_id'
         )
      OR lower(s."shop_domain") IN (
           lower(e."payload"->'context'->>'shop_domain'),
           lower(e."payload"->'payload'->>'shop_domain'),
           lower(e."payload"->'context'->>'shopify_shop'),
           lower(e."payload"->'context'->>'shop')
         )
   WHERE e."store_id" IS NULL
), single AS (
  SELECT "id", min(store_id) AS store_id
    FROM signals
   GROUP BY "id"
  HAVING count(DISTINCT store_id) = 1
)
UPDATE "commerce_event" AS e
   SET "store_id" = single.store_id
  FROM single
 WHERE single."id" = e."id";
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "commerce_event"
    ADD CONSTRAINT "commerce_event_store_id_ermes_store_id_fk"
    FOREIGN KEY ("store_id") REFERENCES "ermes_store"("id") ON DELETE restrict;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commerce_event_store_type_received_idx"
  ON "commerce_event" ("store_id", "event_type", "received_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "ermes_require_event_store"() RETURNS trigger AS $$
BEGIN
  IF NEW."store_id" IS NULL THEN
    RAISE EXCEPTION 'commerce_event %: store_id is required (hard store isolation)',
      NEW."event_id" USING ERRCODE = '23502';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."store_id" IS DISTINCT FROM OLD."store_id"
     AND OLD."store_id" IS NOT NULL THEN
    RAISE EXCEPTION 'commerce_event %: store_id cannot change (hard store isolation)',
      NEW."event_id" USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "commerce_event_store_guard" ON "commerce_event";
--> statement-breakpoint
-- New events must name a store; legacy unattributed rows (store_id NULL) can
-- still be marked processed but are never matched by any store-scoped query.
CREATE TRIGGER "commerce_event_store_guard"
  BEFORE INSERT OR UPDATE OF "store_id" ON "commerce_event"
  FOR EACH ROW EXECUTE FUNCTION "ermes_require_event_store"();
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "commerce_event" WHERE "store_id" IS NULL) THEN
    ALTER TABLE "commerce_event" ALTER COLUMN "store_id" SET NOT NULL;
  END IF;
END $$;
