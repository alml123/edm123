import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";

import {
  verifyClickRedirect,
  signClickRedirect,
} from "../packages/core/dist/email-engagement-tracking.js";
import { parseWorkerEnv } from "../apps/worker/src/runtime/env.ts";
import { resolveClientIpFromForwardedFor } from "../apps/web/src/lib/client-ip.ts";
import { hasFreshSvixHeaders } from "../apps/web/src/lib/resend-svix.ts";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
}

after(async () => {
  if (databaseUrl) {
    const { getPool } = await import("../packages/db/dist/index.js");
    await getPool().end();
  }
});

test("click route returns 400 without matching HMAC (no open redirect)", () => {
  const source = readFileSync(
    new URL("../apps/web/src/app/api/t/click/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /verifyClickRedirect/);
  assert.match(source, /Invalid click signature/);
  assert.match(source, /status:\s*400/);
  const verifyAt = source.indexOf("verifyClickRedirect");
  const redirectAt = source.indexOf("NextResponse.redirect");
  assert.ok(verifyAt > -1 && redirectAt > verifyAt);

  const secret = "synthetic-seven-click-secret";
  const key = "k1";
  const url = "https://ok.example/a";
  const sig = signClickRedirect(secret, key, url);
  assert.equal(verifyClickRedirect(secret, key, url, sig), true);
  assert.equal(verifyClickRedirect(secret, key, url, ""), false);
  assert.equal(
    verifyClickRedirect(secret, key, "https://evil.example", sig),
    false,
  );
  assert.equal(verifyClickRedirect(secret, "k2", url, sig), false);
});

test("clientIp trusts only the rightmost X-Forwarded-For hop", () => {
  assert.equal(
    resolveClientIpFromForwardedFor("1.1.1.1, 2.2.2.2, 3.3.3.3"),
    "3.3.3.3",
  );
  assert.equal(resolveClientIpFromForwardedFor("9.9.9.9"), "9.9.9.9");
  assert.equal(resolveClientIpFromForwardedFor(null), "unknown");
  const source = readFileSync(
    new URL("../apps/web/src/lib/public-security.ts", import.meta.url),
    "utf8",
  );
  const clientIpSource = readFileSync(
    new URL("../apps/web/src/lib/client-ip.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /cf-connecting-ip/);
  assert.doesNotMatch(source, /x-real-ip/);
  assert.doesNotMatch(clientIpSource, /cf-connecting-ip/);
  assert.match(source, /resolveClientIpFromForwardedFor/);
});

test("valid one-click unsubscribe token skips IP rate limit", () => {
  const source = readFileSync(
    new URL(
      "../apps/web/src/app/api/store/email-unsubscribe/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const post = source.slice(source.indexOf("export async function POST"));
  assert.match(post, /skip IP rate limits|Valid opaque token/i);
  // Rate limit only on the invalid-token branch.
  const invalidBranch = post.slice(
    post.indexOf("!target?.email"),
    post.indexOf("getMessagingService().unsubscribe"),
  );
  assert.match(invalidBranch, /enforcePublicRateLimit/);
  const validBranch = post.slice(post.indexOf("getMessagingService().unsubscribe"));
  assert.doesNotMatch(validBranch, /enforcePublicRateLimit/);
});

test("worker production requires APP_URL; Resend send has timeout and sent provider_event_id", () => {
  assert.throws(
    () =>
      parseWorkerEnv({
        DATABASE_URL: "postgresql://x",
        NODE_ENV: "production",
        PREFERENCE_TOKEN_SECRET: "x".repeat(32),
      }),
    /APP_URL is required in production/,
  );
  assert.doesNotThrow(() =>
    parseWorkerEnv({
      APP_URL: "https://app.example",
      DATABASE_URL: "postgresql://x",
      NODE_ENV: "production",
      PREFERENCE_TOKEN_SECRET: "x".repeat(32),
    }),
  );

  const email = readFileSync(
    new URL("../apps/worker/src/email.ts", import.meta.url),
    "utf8",
  );
  assert.match(email, /AbortSignal\.timeout\(20_000\)/);
  assert.match(email, /provider_event_id:\s*`sent:\$\{input\.idempotencyKey\}`/);
});

test("webhook gates secrets after Svix header check; stores bounce type metadata", () => {
  assert.equal(
    hasFreshSvixHeaders({
      svixId: "msg_1",
      svixSignature: "v1,abc",
      svixTimestamp: String(Math.floor(Date.now() / 1000)),
    }),
    true,
  );
  assert.equal(hasFreshSvixHeaders({}), false);

  const route = readFileSync(
    new URL("../apps/web/src/app/api/resend/webhook/route.ts", import.meta.url),
    "utf8",
  );
  const postBody = route.slice(route.indexOf("export async function POST"));
  const headerGate = postBody.indexOf("hasFreshSvixHeaders");
  const secretLookup = postBody.indexOf("getCredential");
  assert.ok(headerGate > -1 && secretLookup > headerGate);
  assert.match(route, /boundedBody\(request,\s*MAX_WEBHOOK_BYTES\)/);
  assert.match(route, /bounce_type/);
  assert.match(route, /bounce_sub_type/);
  assert.match(route, /listStoreIdsForSubscriberEmail|suppressed_stores/);
  assert.match(route, /status:\s*503/);
});

test("CI workflow runs gitleaks and npm audit --omit=dev", () => {
  const ci = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  assert.match(ci, /gitleaks detect/);
  assert.match(ci, /npm audit --omit=dev/);
});

test(
  "smart sending allows same deliveryKey retry after provider failure; one final send",
  { skip: databaseUrl ? false : "TEST_DATABASE_URL is not configured" },
  async () => {
    const {
      getDb,
      MessagingService,
      primaryStoreId,
      runMigrations,
    } = await import("../packages/db/dist/index.js").then(async (db) => ({
      ...db,
      runMigrations: (await import("../packages/db/dist/migrate.js"))
        .runMigrations,
    }));
    await runMigrations();
    const service = new MessagingService(getDb());
    const storeId = await primaryStoreId();
    const suffix = Date.now();
    const email = `smart-retry-${suffix}@example.com`;
    const deliveryKey = `flow/run-${suffix}/0`;
    const now = new Date();

    await service.subscribeWithStatus(email, {
      source: "test",
      store_id: storeId,
    });

    const first = await service.claimMarketingSendWindow({
      deliveryKey,
      email,
      hours: 16,
      now,
      source: "flow:test",
      storeId,
    });
    assert.equal(first.allowed, true);

    // Simulate Resend failure leaving the window occupied by this delivery key.
    const retryWindow = await service.claimMarketingSendWindow({
      deliveryKey,
      email,
      hours: 16,
      now: new Date(now.getTime() + 60_000),
      source: "flow:test",
      storeId,
    });
    assert.equal(retryWindow.allowed, true);

    const other = await service.claimMarketingSendWindow({
      deliveryKey: `${deliveryKey}-other`,
      email,
      hours: 16,
      now: new Date(now.getTime() + 120_000),
      source: "flow:other",
      storeId,
    });
    assert.equal(other.allowed, false);

    const [template] = await service.createEmailTemplates([
      {
        html_content: "<p>hi</p>",
        name: `tmpl-${suffix}`,
        store_id: storeId,
        subject: "hi",
      },
    ]);
    const templateId = String(template.id);

    const claim1 = await service.claimDelivery({
      idempotencyKey: deliveryKey,
      messageKind: "marketing",
      recipientEmail: email,
      templateId,
    });
    assert.equal(claim1.claim, "acquired");
    await service.failDelivery(deliveryKey, "resend timeout");

    const claim2 = await service.claimDelivery({
      idempotencyKey: deliveryKey,
      messageKind: "marketing",
      recipientEmail: email,
      templateId,
    });
    assert.equal(claim2.claim, "acquired");

    await service.logEmailEvent({
      event_type: "sent",
      provider_event_id: `sent:${deliveryKey}`,
      subscriber_email: email,
      template_id: templateId,
    });
    await service.completeDelivery(deliveryKey, {
      providerId: `re_${suffix}`,
      state: "sent",
    });

    const sent = await service.listEmailEvents({
      provider_event_id: `sent:${deliveryKey}`,
    });
    assert.equal(sent.length, 1);

    const final = await service.claimDelivery({
      idempotencyKey: deliveryKey,
      messageKind: "marketing",
      recipientEmail: email,
      templateId,
    });
    assert.equal(final.claim, "complete");
  },
);

test(
  "unresolved bounce fans out suppressions to every store for the email",
  { skip: databaseUrl ? false : "TEST_DATABASE_URL is not configured" },
  async () => {
    const {
      getDb,
      MessagingService,
      primaryStoreId,
    } = await import("../packages/db/dist/index.js");
    const { runMigrations } = await import("../packages/db/dist/migrate.js");
    await runMigrations();
    const service = new MessagingService(getDb());
    const storeId = await primaryStoreId();
    const email = `fanout-bounce-${Date.now()}@example.com`;
    await service.subscribeWithStatus(email, {
      source: "test",
      store_id: storeId,
    });

    const providerEventId = `svix_fanout_${Date.now()}`;
    const result = await service.applyResendDeliverabilityEvent({
      event_type: "bounced",
      message_id: `re_${Date.now()}`,
      metadata: {
        bounce_type: "Permanent",
        bounce_sub_type: "General",
        bounce_message: "hard bounce",
      },
      provider_event_id: providerEventId,
      store_ids: [storeId],
      subscriber_email: email,
    });
    assert.equal(result.duplicate, false);
    assert.equal(
      (result.event?.metadata as Record<string, unknown>)?.bounce_type,
      "Permanent",
    );
    assert.equal(
      (result.event?.metadata as Record<string, unknown>)?.bounce_sub_type,
      "General",
    );

    const suppressions = await service.listMessageSuppressions({
      email,
      store_id: storeId,
      active: true,
    });
    assert.equal(
      suppressions.filter((row) => row.reason === "bounce").length,
      1,
    );

    // Empty store list is the 503 path in the route; service simply logs event.
    const orphanId = `svix_orphan_${Date.now()}`;
    const orphan = await service.applyResendDeliverabilityEvent({
      event_type: "complained",
      metadata: {},
      provider_event_id: orphanId,
      store_ids: [],
      subscriber_email: `nobody-${Date.now()}@example.com`,
    });
    assert.equal(orphan.duplicate, false);
    const orphanSuppressions = await service.listMessageSuppressions({
      email: `nobody-${Date.now()}@example.com`,
      store_id: storeId,
      active: true,
    });
    assert.equal(orphanSuppressions.length, 0);
  },
);
