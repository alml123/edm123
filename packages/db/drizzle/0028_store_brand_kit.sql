-- Per-store brand kit (roadmap item 3, multi-brand native). One JSON object
-- per store; read leniently with defaults. Additive only, idempotent.
ALTER TABLE "ermes_store" ADD COLUMN IF NOT EXISTS "brand_kit" jsonb;
