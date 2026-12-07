-- email_event.campaign_id was never written (missing key alias), so campaign
-- opens/clicks/deliveries were not linked to their campaign. Recover the link
-- from the delivery ledger (provider message id) and from the sent event's
-- metadata.
UPDATE "email_event" e
SET "campaign_id" = l."campaign_id"
FROM "email_delivery_ledger" l
WHERE e."campaign_id" IS NULL
  AND e."message_id" IS NOT NULL
  AND l."provider_id" = e."message_id"
  AND l."campaign_id" IS NOT NULL;
--> statement-breakpoint
UPDATE "email_event"
SET "campaign_id" = "metadata"->>'campaign_id'
WHERE "campaign_id" IS NULL
  AND coalesce("metadata"->>'campaign_id', '') <> '';
