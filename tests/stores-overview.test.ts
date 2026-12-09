import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  createStore,
  getDb,
  getPool,
  getStoresOverview,
  MessagingService,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
let service: MessagingService;
let nzId = "";
let auId = "";

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  nzId = (
    await createStore({
      name: "Overview NZ",
      shopDomain: `ov-nz-${suffix}.myshopify.com`,
    })
  ).id;
  auId = (
    await createStore({
      name: "Overview AU",
      shopDomain: `ov-au-${suffix}.myshopify.com`,
    })
  ).id;
  await service.createEmailSubscribers([
    { email: `a-${suffix}@example.com`, store_id: nzId, subscribed: true },
    { email: `b-${suffix}@example.com`, store_id: nzId, subscribed: true },
    { email: `c-${suffix}@example.com`, store_id: nzId, subscribed: false },
    { email: `d-${suffix}@example.com`, store_id: auId, subscribed: true },
  ]);
  await service.createEmailFlows([
    {
      id: `flow_ov_${suffix}`,
      name: "NZ Welcome",
      reentry_mode: "always",
      status: "active",
      steps: [],
      store_id: nzId,
      trigger_event: "customer.created",
      trigger_delay_hours: 0,
    },
  ]);
});

after(async () => {
  if (databaseUrl) await getPool().end();
});

test(
  "stores overview keeps every store's numbers in its own row",
  { skip },
  async () => {
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 86_400_000);
    const overview = await getStoresOverview(service, { from, to });
    const nz = overview.stores.find((row) => row.store.id === nzId);
    const au = overview.stores.find((row) => row.store.id === auId);
    assert.ok(nz && au, "both stores are listed");
    assert.equal(nz.error, null);
    assert.equal(au.error, null);
    assert.equal(nz.audience.subscribers, 3);
    assert.equal(nz.audience.active_subscribers, 2);
    assert.equal(au.audience.subscribers, 1);
    assert.equal(au.audience.active_subscribers, 1);
    assert.equal(nz.activity.active_flows, 1);
    assert.equal(au.activity.active_flows, 0);
    assert.equal(overview.range.days, 30);
    // Currency is per store and never converted; totals are grouped by currency.
    for (const bucket of overview.totals_by_currency) {
      assert.ok(bucket.currency.length === 3);
    }
  },
);
