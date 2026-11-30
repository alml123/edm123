CREATE TABLE "ermes_store" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"shop_domain" text,
	"merchant" jsonb,
	"credentials" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"delivery_enabled" boolean DEFAULT false NOT NULL,
	"shopify_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ermes_store_shop_domain_unique" UNIQUE("shop_domain")
);
--> statement-breakpoint
CREATE INDEX "ermes_store_updated" ON "ermes_store" USING btree ("updated_at","id");
--> statement-breakpoint
-- Backfill the legacy singleton installation into the first store row when present.
INSERT INTO "ermes_store" (
	"id",
	"name",
	"shop_domain",
	"merchant",
	"credentials",
	"delivery_enabled",
	"shopify_verified_at",
	"created_at",
	"updated_at"
)
SELECT
	'store_legacy_primary',
	COALESCE(NULLIF(merchant->>'storeName', ''), shop_domain, 'Primary store'),
	shop_domain,
	merchant,
	credentials,
	delivery_enabled,
	shopify_verified_at,
	now(),
	updated_at
FROM "ermes_installation"
WHERE id = 1
	AND (
		shop_domain IS NOT NULL
		OR merchant IS NOT NULL
		OR credentials <> '{}'::jsonb
		OR delivery_enabled = true
		OR shopify_verified_at IS NOT NULL
	);
