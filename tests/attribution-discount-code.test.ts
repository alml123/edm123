import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  attributeShopOrders,
  createStore,
  getDb,
  getPool,
  getRevenueAttributionReport,
  MessagingService,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
let service: MessagingService;
let nz: { id: string; shop: string };
let au: { id: string; shop: string };
let nzFlowId = "";
let auFlowId = "";
const welcomeTpl = `tpl_code_welcome_${suffix}`;
const winbackTpl = `tpl_code_winback_${suffix}`;
const auWelcomeTpl = `tpl_code_au_${suffix}`;

const HOUR = 3_600_000;
const now = Date.now();
const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR);

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  const nzShop = `code-nz-${suffix}.myshopify.com`;
  const auShop = `code-au-${suffix}.myshopify.com`;
  nz = {
    id: (await createStore({ name: "Code NZ", shopDomain: nzShop })).id,
    shop: nzShop,
  };
  au = {
    id: (await createStore({ name: "Code AU", shopDomain: auShop })).id,
    shop: auShop,
  };
  await service.createEmailTemplates([
    {
      _publish: true,
      html_content:
        '<p>Your welcome code is inside: <strong>WELCOME10</strong>.</p><a href="https://shop.example/discount/WELCOME10">Shop</a>',
      id: welcomeTpl,
      is_active: true,
      name: "Welcome #1",
      store_id: nz.id,
      subject: "Welcome, here is 10% off",
    },
    {
      _publish: true,
      html_content: "<p>Your return code {{discount_code}}</p>",
      id: winbackTpl,
      is_active: true,
      name: "Win-back #2",
      store_id: nz.id,
      subject: "We miss you",
    },
    {
      _publish: true,
      html_content: "<p>Code AUSAVE15</p>",
      id: auWelcomeTpl,
      is_active: true,
      name: "AU Welcome",
      store_id: au.id,
      subject: "Hi",
    },
  ]);
  const [flow] = await service.createEmailFlows([
    {
      id: `flow_code_${suffix}`,
      name: "NZ Welcome",
      reentry_mode: "always",
      status: "active",
      steps: [],
      store_id: nz.id,
      trigger_event: "customer.created",
      trigger_delay_hours: 0,
    },
  ]);
  nzFlowId = String(flow.id);
  const [auFlow] = await service.createEmailFlows([
    {
      id: `flow_code_au_${suffix}`,
      name: "AU Welcome",
      reentry_mode: "always",
      status: "active",
      steps: [],
      store_id: au.id,
      trigger_event: "customer.created",
      trigger_delay_hours: 0,
    },
  ]);
  auFlowId = String(auFlow.id);
});

after(async () => {
  if (databaseUrl) await getPool().end();
});

let seq = 0;
async function flowRun(flowId: string, storeId: string, email: string) {
  seq += 1;
  const runId = `emrun_code_${suffix}_${seq}`;
  await getPool().query(
    `INSERT INTO email_flow_run(id, flow_id, store_id, subscriber_email, context, started_at)
     VALUES ($1, $2, $3, $4, '{}'::jsonb, now())`,
    [runId, flowId, storeId, email],
  );
  return runId;
}

async function send(input: {
  click?: boolean;
  email: string;
  hoursAgo: number;
  runId: string;
  templateId: string;
}) {
  seq += 1;
  const common = {
    flow_run_id: input.runId,
    flow_step_key: "0",
    message_id: `msg_code_${suffix}_${seq}`,
    subscriber_email: input.email,
    template_id: input.templateId,
  };
  const sent = await service.logEmailEvent({
    ...common,
    event_type: "sent",
    provider_event_id: `code-sent-${suffix}-${seq}`,
  });
  await getPool().query("UPDATE email_event SET created_at=$2 WHERE id=$1", [
    String(sent.id),
    at(input.hoursAgo),
  ]);
  if (input.click) {
    const click = await service.logEmailEvent({
      ...common,
      event_type: "clicked",
      metadata: { click_url: "https://shop.example/" },
      provider_event_id: `code-click-${suffix}-${seq}`,
    });
    await getPool().query("UPDATE email_event SET created_at=$2 WHERE id=$1", [
      String(click.id),
      at(input.hoursAgo - 0.5),
    ]);
  }
  return String(sent.id);
}

async function order(input: {
  amount: string;
  codes?: unknown;
  email: string;
  hoursAgo: number;
  id: string;
  shop: string;
}) {
  const payload = {
    cancelledAt: null,
    createdAt: at(input.hoursAgo).toISOString(),
    currencyCode: "NZD",
    currentTotalPriceSet: {
      shopMoney: { amount: input.amount, currencyCode: "NZD" },
    },
    discountCodes: input.codes ?? [],
    email: input.email,
    id: input.id,
    name: `#${input.id.slice(-5)}`,
    test: false,
    updatedAt: new Date().toISOString(),
  };
  await getPool().query(
    `INSERT INTO shopify_object(id,shop_domain,kind,external_id,payload,source_updated_at)
     VALUES($1,$2,'order',$3,$4,now())
     ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload`,
    [`so_${input.id}`, input.shop, input.id, payload],
  );
}

const row = async (storeId: string, orderId: string) =>
  (
    await getPool().query(
      "SELECT * FROM email_attribution WHERE store_id=$1 AND order_id=$2",
      [storeId, orderId],
    )
  ).rows[0];

test(
  "a static code printed in a sent email attributes an order with no click",
  { skip },
  async () => {
    const email = `static-${suffix}@example.com`;
    const runId = await flowRun(nzFlowId, nz.id, email);
    const sentId = await send({
      email,
      hoursAgo: 40,
      runId,
      templateId: welcomeTpl,
    });
    const orderId = `gid://shopify/Order/81${suffix}`;
    await order({
      amount: "83.10",
      codes: ["welcome10"],
      email,
      hoursAgo: 2,
      id: orderId,
      shop: nz.shop,
    });
    const result = await attributeShopOrders(nz.shop, [orderId]);
    assert.equal(result?.attributed, 1);
    const r = await row(nz.id, orderId);
    assert.equal(r.model, "discount_code");
    assert.equal(r.discount_code, "WELCOME10");
    assert.equal(r.click_event_id, null);
    assert.equal(r.clicked_at, null);
    assert.equal(r.flow_id, nzFlowId);
    assert.equal(r.flow_run_id, runId);
    assert.equal(r.template_id, welcomeTpl);
    assert.ok(r.email_sent_at);
    assert.ok(sentId);
  },
);

test(
  "a unique code Ermes generated for the flow run attributes the order",
  { skip },
  async () => {
    const email = `unique-${suffix}@example.com`;
    const runId = await flowRun(nzFlowId, nz.id, email);
    await getPool().query(
      `INSERT INTO email_discount_code(id, code, flow_id, flow_run_id, step_key, subscriber_email, discount_type, discount_value)
       VALUES ($1, 'BACK-RVQ-7MZ', $2, $3, '0', $4, 'percentage', 20)`,
      [`dc_${suffix}`, nzFlowId, runId, email],
    );
    await send({ email, hoursAgo: 100, runId, templateId: winbackTpl });
    const orderId = `gid://shopify/Order/82${suffix}`;
    await order({
      amount: "100",
      codes: ["back-rvq-7mz"],
      email,
      hoursAgo: 1,
      id: orderId,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [orderId]);
    const r = await row(nz.id, orderId);
    assert.equal(r.model, "discount_code");
    assert.equal(r.discount_code, "BACK-RVQ-7MZ");
    assert.equal(r.flow_run_id, runId);

    // Someone else's unique code (not generated for THIS person's run) never
    // matches, even though the template prints {{discount_code}}.
    const other = `other-${suffix}@example.com`;
    const otherRun = await flowRun(nzFlowId, nz.id, other);
    await send({
      email: other,
      hoursAgo: 10,
      runId: otherRun,
      templateId: winbackTpl,
    });
    const otherOrder = `gid://shopify/Order/83${suffix}`;
    await order({
      amount: "50",
      codes: ["BACK-RVQ-7MZ"],
      email: other,
      hoursAgo: 1,
      id: otherOrder,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [otherOrder]);
    assert.equal(await row(nz.id, otherOrder), undefined);
  },
);

test(
  "codes never cross stores, need a send in the window, and a click wins",
  { skip },
  async () => {
    // AU email carried AUSAVE15; an NZ order using it is not NZ email revenue.
    const email = `cross-${suffix}@example.com`;
    const auRun = await flowRun(auFlowId, au.id, email);
    await send({ email, hoursAgo: 5, runId: auRun, templateId: auWelcomeTpl });
    const nzOrder = `gid://shopify/Order/84${suffix}`;
    await order({
      amount: "60",
      codes: ["AUSAVE15"],
      email,
      hoursAgo: 1,
      id: nzOrder,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [nzOrder]);
    assert.equal(await row(nz.id, nzOrder), undefined);
    assert.equal(await row(au.id, nzOrder), undefined);

    // Send older than the 5-day window: no credit.
    const stale = `stale-${suffix}@example.com`;
    const staleRun = await flowRun(nzFlowId, nz.id, stale);
    await send({
      email: stale,
      hoursAgo: 24 * 6,
      runId: staleRun,
      templateId: welcomeTpl,
    });
    const staleOrder = `gid://shopify/Order/85${suffix}`;
    await order({
      amount: "60",
      codes: ["WELCOME10"],
      email: stale,
      hoursAgo: 1,
      id: staleOrder,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [staleOrder]);
    assert.equal(await row(nz.id, staleOrder), undefined);

    // A code that no email carried: no credit. Partial matches don't count.
    const random = `random-${suffix}@example.com`;
    const randomRun = await flowRun(nzFlowId, nz.id, random);
    await send({
      email: random,
      hoursAgo: 3,
      runId: randomRun,
      templateId: welcomeTpl,
    });
    const randomOrder = `gid://shopify/Order/86${suffix}`;
    await order({
      amount: "60",
      codes: ["WELCOME", "VIP20"],
      email: random,
      hoursAgo: 1,
      id: randomOrder,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [randomOrder]);
    assert.equal(await row(nz.id, randomOrder), undefined);

    // Human click + code: the click model wins (stronger evidence).
    const clicker = `clicker-${suffix}@example.com`;
    const clickRun = await flowRun(nzFlowId, nz.id, clicker);
    await send({
      click: true,
      email: clicker,
      hoursAgo: 3,
      runId: clickRun,
      templateId: welcomeTpl,
    });
    const clickOrder = `gid://shopify/Order/87${suffix}`;
    await order({
      amount: "70",
      codes: ["WELCOME10"],
      email: clicker,
      hoursAgo: 1,
      id: clickOrder,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [clickOrder]);
    const r = await row(nz.id, clickOrder);
    assert.equal(r.model, "last_human_click");
    assert.ok(r.click_event_id);

    // Orders synced before discountCodes existed (no field) are skipped safely.
    const legacy = `gid://shopify/Order/88${suffix}`;
    await order({
      amount: "70",
      codes: null,
      email: random,
      hoursAgo: 1,
      id: legacy,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [legacy]);
    assert.equal(await row(nz.id, legacy), undefined);
  },
);

test(
  "report splits click and discount-code attribution",
  { skip },
  async () => {
    const report = await getRevenueAttributionReport({
      from: at(24 * 7),
      storeId: nz.id,
      to: new Date(now + HOUR),
    });
    assert.equal(report.totals.code_orders, 2);
    assert.equal(report.totals.code_revenue, 183.1);
    assert.equal(report.totals.click_orders, 1);
    assert.equal(report.totals.attributed_orders, 3);
    const codeRow = report.recent_orders.find(
      (r) => r.discount_code === "WELCOME10",
    );
    assert.equal(codeRow?.attribution, "discount_code");
    assert.equal(codeRow?.hours_to_purchase, 38);
    const clickRow = report.recent_orders.find((r) => r.revenue === 70);
    assert.equal(clickRow?.attribution, "click");
  },
);
