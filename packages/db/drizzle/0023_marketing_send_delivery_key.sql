-- Lets a delivery that failed at the provider retry inside the smart-sending
-- window (same idempotency key) without opening the window for other sends.
ALTER TABLE "email_marketing_send_state"
  ADD COLUMN IF NOT EXISTS "last_delivery_key" text;
