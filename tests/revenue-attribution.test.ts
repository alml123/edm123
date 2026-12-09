import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  attributeShopOrders,
  attributeStoreOrders,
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
let nzCampaignId = "";
let nzFlowId = "";
let auCampaignId = "";
const nzTemplate = `tpl_attr_nz_${suffix}`;
const auTemplate = `tpl_attr_au_${suffix}`;

const HOUR = 3_600_000;
const now = Date.now();
const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR);

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  const nzShop = `attr-nz-${suffix}.myshopify.com`;
  const auShop = `attr-au-${suffix}.myshopify.com`;
  nz = {
    id: (await createStore({ name: "Attr NZ", shopDomain: nzShop })).id,
    shop: nzShop,
  };
  au = {
    id: (await createStore({ name: "Attr AU", shopDomain: auShop })).id,
    shop: auShop,
  };
  for (const [store, id] of [
    [nz, nzTemplate],
    [au, auTemplate],
  ] as const) {
    await service.createEmailTemplates([
      {
        _publish: true,
        html_content: "<p>Hi</p>",
        id,
        is_active: true,
        name: `Welcome email ${store.shop}`,
        store_id: store.id,
        subject: "Hi",
      },
    ]);
  }
  const [nzCampaign] = await service.createEmailCampaigns([
    {
      name: "NZ Black Friday",
      status: "draft",
      store_id: nz.id,
      subject: "Sale",
      subscriber_filter: { audience_mode: "all" },
      template_id: nzTemplate,
    },
  ]);
  nzCampaignId = String(nzCampaign.id);
  const [auCampaign] = await service.createEmailCampaigns([
    {
      name: "AU Black Friday",
      status: "draft",
      store_id: au.id,
      subject: "Sale",
      subscriber_filter: { audience_mode: "all" },
      template_id: auTemplate,
    },
  ]);
  auCampaignId = String(auCampaign.id);
  const [flow] = await service.createEmailFlows([
    {
      id: `flow_attr_${suffix}`,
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
});

after(async () => {
  if (databaseUrl) await getPool().end();
});

let seq = 0;
async function sendAndClick(input: {
  campaignId?: string;
  clickHoursAgo: number;
  email: string;
  flowRunId?: string;
  machine?: string;
  stepKey?: string;
  templateId?: string;
}) {
  seq += 1;
  const messageId = `msg_attr_${suffix}_${seq}`;
  const common = {
    campaign_id: input.campaignId ?? null,
    flow_run_id: input.flowRunId ?? null,
    flow_step_key: input.stepKey ?? null,
    message_id: messageId,
    subscriber_email: input.email,
    template_id: input.templateId ?? null,
  };
  const sent = await service.logEmailEvent({
    ...common,
    event_type: "sent",
    provider_event_id: `attr-sent-${suffix}-${seq}`,
  });
  const click = await service.logEmailEvent({
    ...common,
    event_type: "clicked",
    metadata: {
      click_url: "https://shop.example/products/x",
      ...(input.machine ? { machine: input.machine } : {}),
    },
    provider_event_id: `attr-click-${suffix}-${seq}`,
  });
  await getPool().query("UPDATE email_event SET created_at=$2 WHERE id=$1", [
    String(sent.id),
    at(input.clickHoursAgo + 1),
  ]);
  await getPool().query("UPDATE email_event SET created_at=$2 WHERE id=$1", [
    String(click.id),
    at(input.clickHoursAgo),
  ]);
  return String(click.id);
}

async function order(input: {
  amount: string;
  cancelled?: boolean;
  email: string;
  hoursAgo: number;
  id: string;
  shop: string;
  test?: boolean;
}) {
  const payload = {
    cancelledAt: input.cancelled ? at(input.hoursAgo).toISOString() : null,
    createdAt: at(input.hoursAgo).toISOString(),
    currencyCode: "NZD",
    currentTotalPriceSet: {
      shopMoney: { amount: input.amount, currencyCode: "NZD" },
    },
    email: input.email.toUpperCase(),
    id: input.id,
    name: `#${input.id.slice(-4)}`,
    test: Boolean(input.test),
    updatedAt: new Date().toISOString(),
  };
  await getPool().query(
    `INSERT INTO shopify_object(id,shop_domain,kind,external_id,payload,source_updated_at)
     VALUES($1,$2,'order',$3,$4,now())
     ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload`,
    [`so_${input.id}`, input.shop, input.id, payload],
  );
}

const attributionRow = async (storeId: string, orderId: string) =>
  (
    await getPool().query(
      "SELECT * FROM email_attribution WHERE store_id=$1 AND order_id=$2",
      [storeId, orderId],
    )
  ).rows[0];

test(
  "last human click wins; opens, bot clicks and stale clicks never count",
  { skip },
  async () => {
    const email = `buyer1-${suffix}@example.com`;
    // Older human click on the campaign, newer human click in a flow step.
    await sendAndClick({
      campaignId: nzCampaignId,
      clickHoursAgo: 30,
      email,
    });
    const runId = `emrun_attr_${suffix}`;
    await getPool().query(
      `INSERT INTO email_flow_run(id, flow_id, subscriber_email, context, started_at)
       VALUES ($1, $2, $3, '{}'::jsonb, now())`,
      [runId, nzFlowId, email],
    );
    const flowClick = await sendAndClick({
      clickHoursAgo: 10,
      email,
      flowRunId: runId,
      stepKey: "2",
      templateId: nzTemplate,
    });
    // A security-scanner click AFTER the flow click must not steal it.
    await sendAndClick({
      campaignId: nzCampaignId,
      clickHoursAgo: 5,
      email,
      machine: "security_scanner",
    });
    const orderId = `gid://shopify/Order/1${suffix}`;
    await order({
      amount: "120.50",
      email,
      hoursAgo: 2,
      id: orderId,
      shop: nz.shop,
    });
    const result = await attributeShopOrders(nz.shop, [orderId]);
    assert.equal(result?.attributed, 1);
    const row = await attributionRow(nz.id, orderId);
    assert.equal(row.click_event_id, flowClick);
    assert.equal(row.flow_id, nzFlowId);
    assert.equal(row.campaign_id, null);
    assert.equal(row.flow_step_key, "2");
    assert.equal(row.template_id, nzTemplate);
    assert.equal(Number(row.revenue), 120.5);

    // Only an open, no click: not attributed.
    const opener = `opener-${suffix}@example.com`;
    await service.logEmailEvent({
      campaign_id: nzCampaignId,
      event_type: "opened",
      message_id: `msg_open_${suffix}`,
      provider_event_id: `attr-open-${suffix}`,
      subscriber_email: opener,
    });
    const openOrder = `gid://shopify/Order/2${suffix}`;
    await order({
      amount: "50",
      email: opener,
      hoursAgo: 0,
      id: openOrder,
      shop: nz.shop,
    });
    // Click older than the 5-day window: not attributed.
    const stale = `stale-${suffix}@example.com`;
    await sendAndClick({
      campaignId: nzCampaignId,
      clickHoursAgo: 24 * 6,
      email: stale,
    });
    const staleOrder = `gid://shopify/Order/3${suffix}`;
    await order({
      amount: "80",
      email: stale,
      hoursAgo: 1,
      id: staleOrder,
      shop: nz.shop,
    });
    // Click AFTER the order: not attributed.
    const late = `late-${suffix}@example.com`;
    const lateOrder = `gid://shopify/Order/4${suffix}`;
    await order({
      amount: "70",
      email: late,
      hoursAgo: 3,
      id: lateOrder,
      shop: nz.shop,
    });
    await sendAndClick({
      campaignId: nzCampaignId,
      clickHoursAgo: 1,
      email: late,
    });
    const sweep = await attributeStoreOrders({
      since: at(24 * 30),
      storeId: nz.id,
    });
    assert.equal(sweep.attributed, 1);
    assert.equal(await attributionRow(nz.id, openOrder), undefined);
    assert.equal(await attributionRow(nz.id, staleOrder), undefined);
    assert.equal(await attributionRow(nz.id, lateOrder), undefined);
  },
);

test(
  "store isolation: an NZ email click never earns AU revenue",
  { skip },
  async () => {
    const email = `both-${suffix}@example.com`;
    await sendAndClick({ campaignId: nzCampaignId, clickHoursAgo: 4, email });
    const auOrder = `gid://shopify/Order/5${suffix}`;
    await order({
      amount: "99",
      email,
      hoursAgo: 1,
      id: auOrder,
      shop: au.shop,
    });
    const result = await attributeShopOrders(au.shop, [auOrder]);
    assert.equal(result?.attributed, 0);
    assert.equal(await attributionRow(au.id, auOrder), undefined);
    assert.equal(await attributionRow(nz.id, auOrder), undefined);

    // Once they click an AU email, the AU order is AU's.
    await sendAndClick({ campaignId: auCampaignId, clickHoursAgo: 3, email });
    await attributeShopOrders(au.shop, [auOrder]);
    const row = await attributionRow(au.id, auOrder);
    assert.equal(row.campaign_id, auCampaignId);
    // Unknown shop never defaults to a store.
    assert.equal(
      await attributeShopOrders(`unknown-${suffix}.myshopify.com`, [auOrder]),
      null,
    );
  },
);

test(
  "cancelled and test orders are removed; report aggregates per source",
  { skip },
  async () => {
    const email = `cancel-${suffix}@example.com`;
    await sendAndClick({ campaignId: nzCampaignId, clickHoursAgo: 6, email });
    const orderId = `gid://shopify/Order/6${suffix}`;
    await order({
      amount: "40",
      email,
      hoursAgo: 2,
      id: orderId,
      shop: nz.shop,
    });
    await attributeShopOrders(nz.shop, [orderId]);
    assert.ok(await attributionRow(nz.id, orderId));

    const report = await getRevenueAttributionReport({
      from: at(24 * 7),
      storeId: nz.id,
      to: new Date(now + HOUR),
    });
    assert.equal(report.totals.attributed_orders, 2);
    assert.equal(report.totals.attributed_revenue, 160.5);
    assert.equal(report.totals.flow_revenue, 120.5);
    assert.equal(report.totals.campaign_revenue, 40);
    // Store revenue counts every valid NZ order (120.5+50+80+70+40).
    assert.equal(report.totals.store_revenue, 360.5);
    assert.equal(report.by_campaign[0].campaign_id, nzCampaignId);
    assert.equal(report.by_flow[0].name, "NZ Welcome");
    assert.equal(report.by_flow_step[0].step_key, "2");
    assert.match(String(report.by_flow_step[0].template_name), /Welcome email/);
    assert.equal(report.recent_orders.length, 2);

    // Shopify cancels the order: next refresh removes the attribution.
    await order({
      amount: "40",
      cancelled: true,
      email,
      hoursAgo: 2,
      id: orderId,
      shop: nz.shop,
    });
    const result = await attributeShopOrders(nz.shop, [orderId]);
    assert.equal(result?.removed, 1);
    assert.equal(await attributionRow(nz.id, orderId), undefined);

    const testOrder = `gid://shopify/Order/7${suffix}`;
    await order({
      amount: "40",
      email,
      hoursAgo: 1,
      id: testOrder,
      shop: nz.shop,
      test: true,
    });
    await attributeShopOrders(nz.shop, [testOrder]);
    assert.equal(await attributionRow(nz.id, testOrder), undefined);

    // Campaign/flow analytics read the same numbers.
    const flow = await service.getFlowAnalytics(nzFlowId);
    assert.equal(flow.attributed_revenue, 120.5);
    assert.equal(
      (flow.step_metrics[nzTemplate] as { attributed_revenue?: number })
        .attributed_revenue,
      120.5,
    );
    const sales = await service.getSalesAnalytics({
      from: at(24 * 7),
      storeId: nz.id,
      to: new Date(now + HOUR),
    });
    assert.equal(sales.attribution.attributed_revenue, 120.5);
    assert.equal(sales.attribution.by_flow[0].flow_id, nzFlowId);
  },
);
