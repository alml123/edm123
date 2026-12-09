import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { stopBoss } from "../packages/core/dist/index.js";
import {
  createStore,
  getDb,
  getPool,
  MessagingService,
  resolveStoreId,
  resolveStrictStoreId,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";
import { persistEvent } from "../packages/shopify/dist/index.js";

// Regression suite for NZ order #211043 (2026-12-06): a Shopify order event
// arrived without its store and fanned out into AU and Matchá flows. Every
// path below must reject or drop unscoped / conflicting records instead.

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
}
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

type Store = { id: string; shopDomain: string | null };
const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
const email = `cross-store-${suffix}@example.com`;
let service: MessagingService;
let nz: Store;
let au: Store;
let matcha: Store;
const flowIds: Record<string, string> = {};

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  nz = await createStore({
    name: "Hard NZ",
    shopDomain: `hard-nz-${suffix}.myshopify.com`,
  });
  au = await createStore({
    name: "Hard AU",
    shopDomain: `hard-au-${suffix}.myshopify.com`,
  });
  matcha = await createStore({
    name: "Hard Matcha",
    shopDomain: `hard-matcha-${suffix}.myshopify.com`,
  });
  for (const [key, store] of Object.entries({ nz, au, matcha })) {
    await service.subscribeWithStatus(email, {
      source: "hard-isolation-test",
      store_id: store.id,
    });
    const [flow] = await service.createEmailFlows([
      {
        id: `flow_hard_${key}_${suffix}`,
        name: `Post-purchase ${key}`,
        reentry_mode: "always",
        status: "active",
        steps: [],
        store_id: store.id,
        trigger_event: "order.placed",
        trigger_delay_hours: 0,
      },
    ]);
    flowIds[key] = String(flow.id);
  }
});

after(async () => {
  if (databaseUrl) {
    await stopBoss();
    await getPool().end();
  }
});

const ourFlows = (results: { flowId: string }[]) =>
  results
    .map((r) => r.flowId)
    .filter((id) => Object.values(flowIds).includes(id))
    .sort();

test(
  "an order without any store triggers no flow in any store",
  { skip },
  async () => {
    const results = await service.triggerFlowsForEvent(
      "order.placed",
      email,
      { email, order_name: "#ALMLNZ211043" },
      "transactional",
      `order.placed:unscoped:${suffix}`,
    );
    assert.equal(results.length, 1);
    assert.equal(results[0].skipped, true);
    assert.equal(results[0].jobId, undefined);
    assert.match(String(results[0].reason), /store_id required/);
  },
);

test(
  "an NZ order only enters NZ flows, never AU or Matchá",
  { skip },
  async () => {
    const results = await service.triggerFlowsForEvent(
      "order.placed",
      email,
      { email, shop_domain: nz.shopDomain },
      "transactional",
      `order.placed:nz:${suffix}`,
    );
    assert.deepEqual(ourFlows(results), [flowIds.nz]);
    assert.ok(results.every((r) => r.skipped || r.jobId));
  },
);

test(
  "store_id and shop domain that disagree are rejected, not preferred",
  { skip },
  async () => {
    const results = await service.triggerFlowsForEvent(
      "order.placed",
      email,
      { email, store_id: au.id, shop_domain: nz.shopDomain },
      "transactional",
      `order.placed:conflict:${suffix}`,
    );
    assert.equal(ourFlows(results).length, 0);
    assert.equal(results[0].skipped, true);
    await assert.rejects(
      resolveStrictStoreId({ store_id: au.id }, { shop_domain: nz.shopDomain }),
      /Conflicting store signals/,
    );
    await assert.rejects(
      resolveStrictStoreId({ shop_domain: "unknown-shop.myshopify.com" }),
      /Unknown shop domain/,
    );
    await assert.rejects(
      resolveStoreId({ storeId: au.id, shopDomain: nz.shopDomain }),
      /does not match/,
    );
  },
);

test(
  "missing store never falls back to the primary store",
  { skip },
  async () => {
    await assert.rejects(resolveStoreId({}), /Could not resolve store_id/);
    await assert.rejects(
      resolveStoreId({ shopDomain: "nobody.myshopify.com" }),
      /Unknown shop domain/,
    );
    // Only an explicit opt-in may use the primary store.
    assert.ok(await resolveStoreId({ fallbackToPrimary: true }));
  },
);

test(
  "triggering one store's flow with another store's context is refused",
  { skip },
  async () => {
    await assert.rejects(
      service.triggerFlow(flowIds.au, email, { email, store_id: nz.id }),
      /belongs to/,
    );
    await assert.rejects(
      service.triggerFlow(flowIds.au, email, { email }),
      /store/,
    );
  },
);

test(
  "the database rejects a flow run whose store differs from its flow",
  { skip },
  async () => {
    await assert.rejects(
      service.createFlowRunSnapshot({
        context: {},
        flowId: flowIds.nz,
        sourceEventId: `db-guard-cross:${suffix}`,
        stepsSnapshot: [],
        storeId: au.id,
        subscriberEmail: email,
      }),
      (error: Error & { cause?: Error }) =>
        /hard store isolation/.test(String(error.cause?.message ?? error)),
    );

    // A raw insert without store_id inherits the flow's store.
    const runId = `emrun_raw_${suffix}`;
    await getPool().query(
      `INSERT INTO email_flow_run(id, flow_id, subscriber_email, context, started_at)
       VALUES ($1, $2, $3, '{}'::jsonb, now())`,
      [runId, flowIds.matcha, email],
    );
    const { rows } = await getPool().query(
      "SELECT store_id FROM email_flow_run WHERE id=$1",
      [runId],
    );
    assert.equal(rows[0].store_id, matcha.id);

    // Moving the run to another store is rejected.
    await assert.rejects(
      getPool().query("UPDATE email_flow_run SET store_id=$2 WHERE id=$1", [
        runId,
        nz.id,
      ]),
      /hard store isolation/,
    );
    // So is moving a flow that already has runs to another store.
    await assert.rejects(
      getPool().query("UPDATE email_flow SET store_id=$2 WHERE id=$1", [
        flowIds.matcha,
        nz.id,
      ]),
      /hard store isolation/,
    );
    // A run for a flow that does not exist is rejected.
    await assert.rejects(
      getPool().query(
        `INSERT INTO email_flow_run(id, flow_id, subscriber_email, context, started_at)
         VALUES ($1, 'no-such-flow', $2, '{}'::jsonb, now())`,
        [`emrun_orphan_${suffix}`, email],
      ),
      /hard store isolation/,
    );
  },
);

test(
  "commerce events must carry a store and are only visible to that store",
  { skip },
  async () => {
    await assert.rejects(
      getPool().query(
        `INSERT INTO commerce_event(event_id, event_type, payload)
         VALUES ($1, 'order.placed', '{}'::jsonb)`,
        [`order.placed:raw-unscoped:${suffix}`],
      ),
      /store_id is required/,
    );

    const since = new Date(Date.now() - 60_000);
    await service.insertCommerceEvent({
      eventId: `order.placed:scoped-nz:${suffix}`,
      eventType: "order.placed",
      payload: {
        context: { email, store_id: nz.id },
        payload: { email },
        type: "order.placed",
      },
      storeId: nz.id,
    });
    const seenByNz = await service.findCommerceEventSince({
      email,
      eventTypes: ["order.placed"],
      since,
      storeId: nz.id,
    });
    const seenByAu = await service.findCommerceEventSince({
      email,
      eventTypes: ["order.placed"],
      since,
      storeId: au.id,
    });
    assert.equal(seenByNz?.event_type, "order.placed");
    assert.equal(seenByAu, null);
  },
);

test(
  "Shopify events without a resolvable shop are rejected at ingest",
  { skip },
  async () => {
    const base = {
      eventId: `order.placed:shopify:ingest-${suffix}`,
      occurredAt: new Date().toISOString(),
      payload: { email },
      source: "shopify",
      type: "order.placed" as const,
    };
    await assert.rejects(
      persistEvent(getPool(), { ...base, context: { email } }),
      /hard store isolation/,
    );
    await assert.rejects(
      persistEvent(getPool(), {
        ...base,
        context: { email, shop_domain: "ghost.myshopify.com" },
      }),
      /Unknown shop domain/,
    );
    await persistEvent(getPool(), {
      ...base,
      context: { email, shop_domain: au.shopDomain },
    });
    const { rows } = await getPool().query(
      "SELECT store_id, payload FROM commerce_event WHERE event_id=$1",
      [base.eventId],
    );
    assert.equal(rows[0].store_id, au.id);
    assert.equal(rows[0].payload.context.store_id, au.id);
  },
);
