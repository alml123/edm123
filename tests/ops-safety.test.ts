import assert from "node:assert/strict";
import { before, test } from "node:test";

import { EmailDeliveryDisabledError } from "../packages/core/dist/installation.js";
import {
  assertNotPaused,
  assertSendAllowed,
  createStore,
  deferDelayMs,
  effectiveDailyCap,
  getDb,
  getOpsHealth,
  getPool,
  getSendSafety,
  markAlertsNotified,
  MessagingService,
  recordHeartbeat,
  recordStoreSend,
  resetSendSafetyCache,
  SendCapReachedError,
  SendPausedError,
  setSendPause,
  setStoreDailyCap,
  storeSentLast24h,
  syncOpsAlerts,
} from "../packages/db/dist/index.js";
import {
  getMigrationStatus,
  runMigrations,
} from "../packages/db/dist/migrate.js";
import { withDeliveryGate } from "../apps/worker/src/delivery-gate.ts";
import { renderAlertEmail } from "../apps/worker/src/ops-alerts.ts";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
let nz: { id: string };
let au: { id: string };
let service: MessagingService;

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  nz = await createStore({
    name: "Ops NZ",
    shopDomain: `ops-nz-${suffix}.myshopify.com`,
  });
  au = await createStore({
    name: "Ops AU",
    shopDomain: `ops-au-${suffix}.myshopify.com`,
  });
});

async function clearSafety() {
  await getPool().query("DELETE FROM runtime_setting WHERE key='send_safety'");
  resetSendSafetyCache();
}

test(
  "migration 0026 applied and status reports nothing pending",
  { skip },
  async () => {
    const status = await getMigrationStatus();
    assert.equal(status.error, undefined);
    assert.deepEqual(status.pending, []);
    assert.equal(status.latest_applied, "0026_ops_observability_send_safety");
    assert.equal(status.applied >= status.expected, true);
  },
);

test(
  "store pause holds only that store; global pause holds every store",
  { skip },
  async () => {
    await clearSafety();
    await assertSendAllowed(nz.id, "marketing");
    await setSendPause({ actor: "ops@test", paused: true, storeId: nz.id });
    resetSendSafetyCache();
    await assert.rejects(
      assertSendAllowed(nz.id, "marketing"),
      SendPausedError,
    );
    await assert.rejects(
      assertSendAllowed(nz.id, "transactional"),
      SendPausedError,
    );
    await assert.rejects(assertNotPaused(nz.id), SendPausedError);
    // Isolation: pausing NZ never affects AU.
    await assertSendAllowed(au.id, "marketing");

    await setSendPause({
      actor: "ops@test",
      paused: true,
      storeId: null,
      reason: "incident",
    });
    resetSendSafetyCache();
    await assert.rejects(
      assertSendAllowed(au.id, "marketing"),
      SendPausedError,
    );
    const safety = await getSendSafety();
    assert.equal(safety.global_paused, true);
    assert.equal(safety.global_reason, "incident");
    assert.equal(safety.stores[nz.id].paused_by, "ops@test");

    await setSendPause({ actor: "ops@test", paused: false, storeId: null });
    await setSendPause({ actor: "ops@test", paused: false, storeId: nz.id });
    resetSendSafetyCache();
    await assertSendAllowed(nz.id, "marketing");
    await assertSendAllowed(au.id, "marketing");
  },
);

test(
  "pause and cap errors are deferred by the worker gate, with longer delays",
  { skip },
  async () => {
    const paused = new SendPausedError("store", "x");
    const capped = new SendCapReachedError("x", 5, 5);
    assert.ok(paused instanceof EmailDeliveryDisabledError);
    assert.ok(capped instanceof EmailDeliveryDisabledError);
    assert.equal(deferDelayMs(paused), 120_000);
    assert.equal(deferDelayMs(capped), 900_000);
    assert.equal(deferDelayMs(new EmailDeliveryDisabledError()), 60_000);
    let deferredWith: unknown;
    await withDeliveryGate({
      defer: async (error) => {
        deferredWith = error;
      },
      enabled: async () => true,
      run: async () => {
        throw capped;
      },
    });
    assert.equal(deferredWith, capped);
  },
);

test(
  "24h cap blocks marketing over the cap, never transactional, per store",
  { skip },
  async () => {
    await clearSafety();
    await setStoreDailyCap(nz.id, 2);
    resetSendSafetyCache();
    await recordStoreSend(nz.id, "marketing");
    await recordStoreSend(nz.id, "transactional"); // not counted
    assert.equal(await storeSentLast24h(nz.id), 1);
    await assertSendAllowed(nz.id, "marketing");
    await recordStoreSend(nz.id, "marketing");
    await assert.rejects(
      assertSendAllowed(nz.id, "marketing"),
      SendCapReachedError,
    );
    await assertSendAllowed(nz.id, "transactional");
    // AU has its own window.
    assert.equal(await storeSentLast24h(au.id), 0);
    await assertSendAllowed(au.id, "marketing");

    await setStoreDailyCap(nz.id, null);
    resetSendSafetyCache();
    const auto = await effectiveDailyCap(nz.id);
    assert.equal(auto.explicit, false);
    assert.equal(auto.cap, 1000);
    await assert.rejects(setStoreDailyCap(nz.id, 0), /whole number/);
  },
);

test("default cap is 1.5x the store's subscribed list", { skip }, async () => {
  const big = await createStore({
    name: "Ops Big",
    shopDomain: `ops-big-${suffix}.myshopify.com`,
  });
  const values = Array.from(
    { length: 1000 },
    (_, i) =>
      `('sub_ops_${suffix}_${i}', '${big.id}', 'p${i}-${suffix}@example.com', true)`,
  ).join(",");
  await getPool().query(
    `INSERT INTO email_subscriber(id, store_id, email, subscribed) VALUES ${values}`,
  );
  resetSendSafetyCache();
  assert.equal((await effectiveDailyCap(big.id)).cap, 1500);
});

test(
  "alerts open, notify once, re-open after resolving",
  { skip },
  async () => {
    await getPool().query("DELETE FROM ops_alert");
    const candidate = {
      detail: "5 failed",
      key: `send_failures:${nz.id}`,
      severity: "critical" as const,
      store_id: nz.id,
      title: "Ops NZ: send failures",
    };
    let due = await syncOpsAlerts([candidate]);
    assert.equal(due.length, 1);
    await markAlertsNotified([candidate.key]);
    due = await syncOpsAlerts([candidate]);
    assert.equal(due.length, 0, "no re-notify within 12h");
    await syncOpsAlerts([]);
    const { rows } = await getPool().query(
      "SELECT resolved_at FROM ops_alert WHERE key=$1",
      [candidate.key],
    );
    assert.ok(rows[0].resolved_at);
    due = await syncOpsAlerts([candidate]);
    assert.equal(due.length, 1, "a recurrence notifies again");
    const email = renderAlertEmail(due, "https://app.example");
    assert.match(email.subject, /严重告警/);
    assert.match(email.html, /\/messaging\/health/);
  },
);

test(
  "health snapshot includes heartbeat, per-store metrics and pause state",
  { skip },
  async () => {
    await recordHeartbeat({
      service: "worker",
      startedAt: new Date(),
      version: "abc123",
    });
    await setSendPause({ actor: "ops@test", paused: true, storeId: au.id });
    const health = await getOpsHealth();
    assert.equal(
      health.heartbeats.find(
        (row: { service: string }) => row.service === "worker",
      )?.version,
      "abc123",
    );
    const auHealth = health.stores.find((row) => row.store_id === au.id);
    assert.equal(auHealth?.paused, true);
    const nzHealth = health.stores.find((row) => row.store_id === nz.id);
    assert.equal(nzHealth?.paused, false);
    assert.equal(nzHealth?.sent_24h_counter, 2);
    assert.ok(Array.isArray(health.queues) || health.queues === null);
    await setSendPause({ actor: "ops@test", paused: false, storeId: au.id });
    void service;
  },
);

test("alert evaluation runs against a real schema", { skip }, async () => {
  const { computeAlertCandidates } =
    await import("../packages/db/dist/index.js");
  const candidates = await computeAlertCandidates();
  assert.ok(Array.isArray(candidates));
});

test(
  "campaign confirmation is stored and cleared; fan-out tolerance",
  { skip },
  async () => {
    const { maxAllowedAudience } =
      await import("../packages/core/dist/index.js");
    assert.equal(maxAllowedAudience(0), 100);
    assert.equal(maxAllowedAudience(1000), 1200);
    assert.equal(maxAllowedAudience(100), 200);
    const [template] = await service.createEmailTemplates([
      { html_content: "<p>x</p>", name: "t", store_id: nz.id, subject: "s" },
    ]);
    await service.publishEmailTemplateVersion(String(template.id));
    const [campaign] = await service.createEmailCampaigns([
      {
        name: "c",
        status: "draft",
        store_id: nz.id,
        subject: "s",
        template_id: template.id,
      },
    ]);
    const confirmed = await service.updateEmailCampaigns({
      confirmed_at: new Date(),
      confirmed_by: "ops@test",
      confirmed_recipient_count: 42,
      id: String(campaign.id),
      status: "scheduled",
    });
    assert.equal(confirmed.confirmed_recipient_count, 42);
    assert.equal(confirmed.confirmed_by, "ops@test");
    const cleared = await service.updateEmailCampaigns({
      confirmed_at: null,
      confirmed_by: null,
      confirmed_recipient_count: null,
      id: String(campaign.id),
      status: "draft",
    });
    assert.equal(cleared.confirmed_recipient_count, null);
  },
);
