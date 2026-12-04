import assert from "node:assert/strict";
import { after, test } from "node:test";

import {
  getDb,
  getPool,
  MessagingService,
  primaryStoreId,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
}

after(async () => {
  if (databaseUrl) {
    await getPool().end();
  }
});

test(
  "Resend deliverability apply is concurrent-safe and retries after mid-txn failure",
  { skip: databaseUrl ? false : "TEST_DATABASE_URL is not configured" },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const storeId = await primaryStoreId();
    const email = `webhook-idem-${Date.now()}@example.com`;

    await service.subscribeWithStatus(email, {
      source: "test",
      store_id: storeId,
    });

    const providerEventId = `svix_concurrent_${Date.now()}`;
    const payload = {
      event_type: "bounced" as const,
      message_id: `re_${Date.now()}`,
      metadata: { provider: "resend", test: true },
      provider_event_id: providerEventId,
      store_id: storeId,
      subscriber_email: email,
    };

    // Mid-flight failure: invalid store FK aborts the whole transaction
    // (event insert + suppression), so a later retry can still win.
    await assert.rejects(
      () =>
        service.applyResendDeliverabilityEvent({
          ...payload,
          provider_event_id: `${providerEventId}_fail`,
          store_id: "store_does_not_exist_for_fk",
        }),
      /foreign key|violates|store/i,
    );
    const afterFail = await service.listEmailEvents({
      provider_event_id: `${providerEventId}_fail`,
    });
    assert.equal(afterFail.length, 0);
    const suppressionAfterFail = await service.listMessageSuppressions({
      email,
      store_id: storeId,
      active: true,
    });
    assert.equal(
      suppressionAfterFail.filter((row) => row.reason === "bounce").length,
      0,
    );

    const retry = await service.applyResendDeliverabilityEvent({
      ...payload,
      provider_event_id: `${providerEventId}_fail`,
    });
    assert.equal(retry.duplicate, false);
    assert.ok(retry.event);

    const concurrentId = `svix_race_${Date.now()}`;
    const racePayload = {
      ...payload,
      provider_event_id: concurrentId,
    };
    const results = await Promise.all([
      service.applyResendDeliverabilityEvent(racePayload),
      service.applyResendDeliverabilityEvent(racePayload),
      service.applyResendDeliverabilityEvent(racePayload),
    ]);
    const winners = results.filter((row) => !row.duplicate);
    const duplicates = results.filter((row) => row.duplicate);
    assert.equal(winners.length, 1);
    assert.equal(duplicates.length, 2);

    const events = await service.listEmailEvents({
      provider_event_id: concurrentId,
    });
    assert.equal(events.length, 1);

    const suppressions = await service.listMessageSuppressions({
      email,
      store_id: storeId,
      active: true,
    });
    assert.equal(
      suppressions.filter((row) => row.reason === "bounce").length,
      1,
    );

    const subscriber = (
      await service.listEmailSubscribers({ email, store_id: storeId })
    )[0];
    const properties =
      (subscriber.properties as Record<string, unknown> | null) ?? {};
    assert.equal(properties.email_status, "bounced");
    // Two successful applies (fail-retry + concurrent winner) → issue_count 2
    assert.equal(Number(properties.issue_count), 2);

    // Explicit duplicate replay must not bump again.
    const replay = await service.applyResendDeliverabilityEvent(racePayload);
    assert.equal(replay.duplicate, true);
    const afterReplay = (
      await service.listEmailSubscribers({ email, store_id: storeId })
    )[0];
    const afterProps =
      (afterReplay.properties as Record<string, unknown> | null) ?? {};
    assert.equal(Number(afterProps.issue_count), 2);
  },
);
