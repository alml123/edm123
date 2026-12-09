import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  createStore,
  getDb,
  getPool,
  MessagingService,
  storeScopedRecipeId,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
let service: MessagingService;
let nzId = "";
let auId = "";
const nzOwnFlowId = `flow_mason_cart_${suffix}`;

function templateIds(steps: unknown): string[] {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (key === "template_id" && typeof child === "string") out.push(child);
        else walk(child);
      }
    }
  };
  walk(steps);
  return out;
}

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  nzId = (
    await createStore({
      name: "Recipe NZ",
      shopDomain: `rc-nz-${suffix}.myshopify.com`,
    })
  ).id;
  auId = (
    await createStore({
      name: "Recipe AU",
      shopDomain: `rc-au-${suffix}.myshopify.com`,
    })
  ).id;
  // Mason's own (imported) abandoned-cart flow in NZ, tagged as that recipe.
  await service.createEmailFlows([
    {
      id: nzOwnFlowId,
      name: "Mason Abandoned Cart",
      reentry_mode: "always",
      status: "active",
      steps: [{ step_id: "x", type: "delay", delay_hours: 2 }],
      store_id: nzId,
      tags: ["recipe:abandoned-cart"],
      trigger_event: "cart.abandoned",
      trigger_delay_hours: 0,
    },
  ]);
});

after(async () => {
  if (databaseUrl) await getPool().end();
});

test(
  "the same recipe installs separately into each store",
  { skip },
  async () => {
    const nz = await service.installFlowRecipesForStore(nzId, ["welcome"]);
    const au = await service.installFlowRecipesForStore(auId, ["welcome"]);
    assert.equal(nz.created_flow_ids.length, 1);
    assert.equal(au.created_flow_ids.length, 1);
    assert.notEqual(nz.created_flow_ids[0], au.created_flow_ids[0]);

    const nzFlow = await service.retrieveEmailFlow(nz.created_flow_ids[0]!);
    const auFlow = await service.retrieveEmailFlow(au.created_flow_ids[0]!);
    assert.equal(nzFlow.store_id, nzId);
    assert.equal(auFlow.store_id, auId);
    assert.equal(nzFlow.status, "draft");
    assert.ok((nzFlow.tags as string[]).includes("recipe:welcome"));

    // Email steps point at the store's own template copy, and stay disabled.
    for (const [flow, storeId] of [
      [nzFlow, nzId],
      [auFlow, auId],
    ] as const) {
      const ids = templateIds(flow.steps);
      assert.ok(ids.length > 0);
      for (const id of ids) {
        const template = await service.retrieveEmailTemplate(id);
        assert.equal(template.store_id, storeId);
        assert.equal(id, storeScopedRecipeId(id.split("__")[0]!, storeId));
      }
      for (const step of flow.steps as Array<Record<string, unknown>>) {
        if (step.type === "email") assert.equal(step.step_status, "disabled");
      }
    }
  },
);

test("install is idempotent and create-only", { skip }, async () => {
  const again = await service.installFlowRecipesForStore(nzId, [
    "welcome",
    "abandoned-cart",
  ]);
  assert.equal(again.created_flow_ids.length, 0);
  assert.deepEqual(
    again.existing_flow_ids.sort(),
    [nzOwnFlowId, storeScopedRecipeId("flow_medusa_welcome_v2", nzId)].sort(),
  );
  // Mason's own flow is untouched.
  const own = await service.retrieveEmailFlow(nzOwnFlowId);
  assert.equal(own.status, "active");
  assert.deepEqual(own.steps, [
    { step_id: "x", type: "delay", delay_hours: 2 },
  ]);
});

test("catalogue reports installs per store", { skip }, async () => {
  const nz = await service.getStoreFlowRecipeCatalogue(nzId);
  const au = await service.getStoreFlowRecipeCatalogue(auId);
  const nzCart = nz.find((row) => row.key === "abandoned-cart")!;
  const auCart = au.find((row) => row.key === "abandoned-cart")!;
  assert.equal(nzCart.flow_installed, true);
  assert.equal(nzCart.flow_id, nzOwnFlowId);
  assert.equal(auCart.flow_installed, false);
  assert.equal(au.find((row) => row.key === "welcome")!.flow_installed, true);
});

test("install requires a store", { skip }, async () => {
  await assert.rejects(service.installFlowRecipesForStore("", ["welcome"]));
  await assert.rejects(
    service.installFlowRecipesForStore("store_does_not_exist", ["welcome"]),
  );
});
