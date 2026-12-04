ALTER TABLE "email_marketing_send_state"
  ADD COLUMN IF NOT EXISTS "last_delivery_key" text;
