import assert from "node:assert/strict";
import { after, test } from "node:test";

import {
  createStore,
  getDb,
  getPool,
  MessagingService,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

// Ported from cursor/security-audit-six: a Resend bounce/complaint is applied
// once per svix-id, atomically, and only in the store that sent the email.

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
}
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

after(async () => {
  if (databaseUrl) await getPool().end();
});

test(
  "duplicate and concurrent Resend bounces count once, only in the sending store",
  { skip },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
    const nz = await createStore({
      name: "Atomic NZ",
      shopDomain: `atomic-nz-${suffix}.myshopify.com`,
    });
    const au = await createStore({
      name: "Atomic AU",
      shopDomain: `atomic-au-${suffix}.myshopify.com`,
    });
    const email = `atomic-${suffix}@example.com`;
    for (const store of [nz, au]) {
      await service.subscribeWithStatus(email, {
        source: "test",
        store_id: store.id,
      });
    }

    const base = {
      event_type: "bounced" as const,
      message_id: `re_${suffix}`,
      metadata: { provider: "resend" },
      provider_event_id: `svix_${suffix}`,
      store_id: nz.id,
      subscriber_email: email,
    };

    // A failed attempt rolls back the event row too, so the retry applies.
    await assert.rejects(() =>
      service.applyResendDeliverabilityEvent({
        ...base,
        store_id: "store_does_not_exist",
      }),
    );
    assert.equal(
      (
        await service.listEmailEvents({
          provider_event_id: base.provider_event_id,
        })
      ).length,
      0,
    );

    const results = await Promise.all([
      service.applyResendDeliverabilityEvent(base),
      service.applyResendDeliverabilityEvent(base),
      service.applyResendDeliverabilityEvent(base),
    ]);
    assert.equal(results.filter((r) => !r.duplicate).length, 1);
    const again = await service.applyResendDeliverabilityEvent(base);
    assert.equal(again.duplicate, true);

    const events = await service.listEmailEvents({
      provider_event_id: base.provider_event_id,
    });
    assert.equal(events.length, 1);

    const nzState = await service.getSuppressionState(
      email,
      "marketing",
      nz.id,
    );
    assert.equal(nzState.allowed, false);
    const auState = await service.getSuppressionState(
      email,
      "marketing",
      au.id,
    );
    assert.equal(auState.allowed, true, "AU must not be suppressed");

    const [nzProfile] = await service.listEmailSubscribers({
      email,
      store_id: nz.id,
    });
    const props = nzProfile.properties as Record<string, unknown>;
    assert.equal(props.email_status, "bounced");
    assert.equal(Number(props.issue_count), 1);
    const [auProfile] = await service.listEmailSubscribers({
      email,
      store_id: au.id,
    });
    assert.equal(
      (auProfile.properties as Record<string, unknown> | null)?.issue_count,
      undefined,
    );

    // Unknown store: the event is logged, nothing is suppressed anywhere.
    const orphan = await service.applyResendDeliverabilityEvent({
      ...base,
      provider_event_id: `svix_orphan_${suffix}`,
      store_id: null,
      subscriber_email: `orphan-${suffix}@example.com`,
    });
    assert.equal(orphan.duplicate, false);
    for (const store of [nz, au]) {
      const state = await service.getSuppressionState(
        `orphan-${suffix}@example.com`,
        "marketing",
        store.id,
      );
      assert.equal(state.allowed, true);
    }
  },
);
