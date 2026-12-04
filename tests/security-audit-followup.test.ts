import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { mergeSendJobOptions } from "../packages/core/dist/queue.js";

test("pg-boss sendJob defaults enable retryBackoff", () => {
  assert.deepEqual(mergeSendJobOptions(), { retryBackoff: true });
  assert.deepEqual(mergeSendJobOptions({ retryLimit: 5 }), {
    retryBackoff: true,
    retryLimit: 5,
  });
  assert.deepEqual(mergeSendJobOptions({ retryBackoff: false }), {
    retryBackoff: false,
  });
});

test("Resend send path sets Idempotency-Key via delivery id and rechecks suppression", () => {
  const source = readFileSync(
    new URL("../apps/worker/src/email.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /idempotencyKey:\s*input\.idempotencyKey/);
  assert.match(source, /getSuppressionState/);
  const suppressionAt = source.indexOf("getSuppressionState");
  const sendAt = source.indexOf("emails.send");
  assert.ok(suppressionAt > -1 && sendAt > -1);
  assert.ok(
    suppressionAt < sendAt,
    "suppression must be re-checked before Resend emails.send",
  );
});

test("email unsubscribe GET only validates token and does not unsubscribe", () => {
  const source = readFileSync(
    new URL(
      "../apps/web/src/app/api/store/email-unsubscribe/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const getBlock = source.slice(
    source.indexOf("export async function GET"),
    source.indexOf("export async function POST"),
  );
  assert.match(source, /export async function GET/);
  assert.match(source, /export async function POST/);
  assert.match(getBlock, /valid:\s*Boolean/);
  assert.doesNotMatch(getBlock, /\.unsubscribe\(/);
  assert.match(
    source.slice(source.indexOf("export async function POST")),
    /\.unsubscribe\(/,
  );

  const page = readFileSync(
    new URL("../apps/web/src/app/unsubscribe/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /method="post" action="\/api\/store\/email-unsubscribe"/);
  assert.doesNotMatch(page, /getMessagingService\(\)\.unsubscribe/);
});

test("0022/0023 migrations are idempotent; suppression uses partial active index", () => {
  const migration22 = readFileSync(
    new URL(
      "../packages/db/drizzle/0022_security_audit_indexes.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    migration22,
    /CREATE INDEX IF NOT EXISTS "IDX_email_subscriber_email"/,
  );
  assert.match(
    migration22,
    /CREATE INDEX IF NOT EXISTS "message_suppression_store_email_active_idx"/,
  );
  assert.match(
    migration22,
    /CREATE INDEX IF NOT EXISTS "shopify_webhook_shop_state_ready"/,
  );
  assert.match(
    migration22,
    /CREATE INDEX IF NOT EXISTS "shopify_recovery_dispatch"/,
  );

  const migration23 = readFileSync(
    new URL(
      "../packages/db/drizzle/0023_message_suppression_partial_index.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(migration23, /DROP INDEX IF EXISTS "message_suppression_store_email_active_idx"/);
  assert.match(migration23, /CREATE INDEX IF NOT EXISTS "message_suppression_store_email_active_idx"/);
  assert.match(migration23, /WHERE "active" = true/);
});

test("production env fallbacks for APP_URL / STOREFRONT_URL are removed", () => {
  const preferencesLink = readFileSync(
    new URL(
      "../apps/web/src/app/api/preferences/link/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(
    preferencesLink,
    /process\.env\.APP_URL\s*\?\?\s*"http:\/\/localhost:3025"/,
  );
  assert.match(preferencesLink, /APP_URL is required/);

  const processors = readFileSync(
    new URL("../apps/worker/src/processors.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    processors,
    /process\.env\.STOREFRONT_URL\s*\?\?\s*"https:\/\/example\.com"/,
  );
});
