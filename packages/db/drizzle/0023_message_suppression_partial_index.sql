-- Convert message_suppression hot-path index to a partial index on active rows.
-- Safe to re-run: DROP IF EXISTS + CREATE IF NOT EXISTS.
DROP INDEX IF EXISTS "message_suppression_store_email_active_idx";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "message_suppression_store_email_active_idx"
  ON "message_suppression" USING btree ("store_id","email")
  WHERE "active" = true;
