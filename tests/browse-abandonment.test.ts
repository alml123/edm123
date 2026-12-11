import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { stopBoss } from "../packages/core/dist/index.js";
import { evaluateTriggerConditions } from "../packages/core/dist/delivery-policy.js";
import { evaluateFlowCondition } from "../packages/core/dist/flow-runtime.js";
import {
  createStore,
  getDb,
  getPool,
  MessagingService,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";
import {
  browseIdentitySendKey,
  browseIdentityToken,
  storefrontProductViewed,
} from "../packages/shopify/dist/index.js";

// Browse abandonment: only verifiable viewers (logged-in customer, cart
// identity, email click) on THIS store's list produce product.viewed events.

process.env.PREFERENCE_TOKEN_SECRET ||= "browse-test-secret-0000000000000000";
const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
const nzShop = `browse-nz-${suffix}.myshopify.com`;
const auShop = `browse-au-${suffix}.myshopify.com`;
const subscriber = `browser-${suffix}@example.com`;
const sendKey = `flow/run_${suffix}/0`;
const productId = "gid://shopify/Product/8226517582135";
let service: MessagingService;
let nzId: string;

test("browse identity token round-trips, rejects tampering and expiry", () => {
  const now = Date.UTC(2026, 11, 11);
  const token = browseIdentityToken(sendKey, now);
  assert.equal(browseIdentitySendKey(token, now), sendKey);
  assert.equal(token.includes("@"), false);
  const [key, exp, sig] = token.split(".");
  assert.equal(
    browseIdentitySendKey(`${key}.${exp}.${"0".repeat(32)}`, now),
    null,
  );
  assert.equal(
    browseIdentitySendKey(`${key}.${Number(exp) + 1}.${sig}`, now),
    null,
  );
  assert.equal(
    browseIdentitySendKey(token, now + 61 * 86400_000),
    null,
    "expires after 60 days",
  );
  assert.equal(browseIdentitySendKey("garbage", now), null);
});

test("contains matches inside order items (cross-sell conditions)", () => {
  const context = {
    items: [
      { title: "Tongkat Ali", product_url: "https://x.test/products/tongkat" },
    ],
  };
  const cond = (value: string) => [
    { field: "items", operator: "contains" as const, value },
  ];
  assert.equal(evaluateTriggerConditions(cond("tongkat"), null, context), true);
  assert.equal(
    evaluateTriggerConditions(cond("Fadogia"), null, context),
    false,
  );
  assert.equal(
    evaluateFlowCondition(
      {
        type: "condition",
        conditions: [
          { field: "items", operator: "contains", value: "tongkat" },
        ],
      },
      context,
    ),
    true,
  );
  // Cross-sell rule: bought Tongkat but not Fadogia yet.
  const rule = {
    type: "condition" as const,
    match: "all" as const,
    conditions: [
      { field: "items", operator: "contains" as const, value: "tongkat" },
      { field: "items", operator: "not_contains" as const, value: "fadogia" },
    ],
  };
  assert.equal(evaluateFlowCondition(rule, context), true);
  assert.equal(
    evaluateFlowCondition(rule, {
      items: [...context.items, { title: "Fadogia Agrestis" }],
    }),
    false,
  );
  assert.equal(
    evaluateTriggerConditions(
      [{ field: "items", operator: "not_contains", value: "fadogia" }],
      null,
      context,
    ),
    true,
  );
  // Plain strings keep their old case-sensitive behaviour in flow steps.
  assert.equal(
    evaluateFlowCondition(
      {
        type: "condition",
        conditions: [{ field: "name", operator: "contains", value: "ab" }],
      },
      { name: "AB" },
    ),
    false,
  );
});

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  const nz = await createStore({ name: "Browse NZ", shopDomain: nzShop });
  await createStore({ name: "Browse AU", shopDomain: auShop });
  nzId = nz.id;
  const pool = getPool();
  for (const shop of [nzShop, auShop])
    await pool.query(
      "INSERT INTO shopify_connector(shop_domain,enabled,started_at) VALUES($1,true,now()-interval '3 days')",
      [shop],
    );
  // Subscribed in NZ only.
  await service.subscribeWithStatus(subscriber, {
    source: "browse-test",
    store_id: nz.id,
  });
  await pool.query(
    "INSERT INTO email_delivery_ledger(idempotency_key,recipient_email,template_id,message_kind) VALUES($1,$2,'tpl','marketing')",
    [sendKey, subscriber],
  );
  await pool.query(
    `INSERT INTO shopify_object(id,shop_domain,kind,external_id,payload,source_updated_at)
     VALUES($1,$2,'product',$3,$4,now())`,
    [
      `browse-product-${suffix}`,
      nzShop,
      productId,
      {
        id: productId,
        title: "Tongkat Ali",
        handle: "tongkat",
        status: "ACTIVE",
        onlineStoreUrl: "https://alphamenslab.co.nz/products/tongkat",
        featuredMedia: {
          preview: { image: { url: "https://cdn.test/t.jpg", altText: "TA" } },
        },
        variants: [{ id: "gid://shopify/ProductVariant/1", price: "64.95" }],
      },
    ],
  );
});

after(async () => {
  if (databaseUrl) {
    await stopBoss();
    await getPool().end();
  }
});

const viewedRows = async (shop: string) =>
  (
    await getPool().query(
      "SELECT payload, store_id FROM commerce_event WHERE event_type='product.viewed' AND payload->'payload'->>'shop_domain'=$1",
      [shop],
    )
  ).rows;

test(
  "email-click viewer on their own store becomes a product.viewed event with catalog details",
  { skip },
  async () => {
    const result = await storefrontProductViewed(nzShop, {
      click_token: browseIdentityToken(sendKey),
      product_id: "8226517582135",
      product_title: "<forged title>",
    });
    assert.deepEqual(result, { success: true, accepted: true });
    const rows = await viewedRows(nzShop);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].store_id, nzId);
    const payload = rows[0].payload.payload;
    assert.equal(payload.email, subscriber);
    assert.equal(payload.product_title, "Tongkat Ali");
    assert.equal(
      payload.product_url,
      "https://alphamenslab.co.nz/products/tongkat",
    );
    assert.equal(payload.product_price, "64.95");
    assert.equal(payload.identified_via, "email_click");
    assert.equal(payload.items[0].thumbnail, "https://cdn.test/t.jpg");
    // A second view within the hour is the same event.
    await storefrontProductViewed(nzShop, {
      click_token: browseIdentityToken(sendKey),
      product_id: "8226517582135",
    });
    assert.equal((await viewedRows(nzShop)).length, 1);
  },
);

test(
  "the same click identity on a store they are not subscribed to is ignored",
  { skip },
  async () => {
    const result = await storefrontProductViewed(auShop, {
      click_token: browseIdentityToken(sendKey),
      product_id: "8226517582135",
    });
    assert.deepEqual(result, { success: true, accepted: false });
    assert.equal((await viewedRows(auShop)).length, 0);
  },
);

test(
  "a raw email from the page is never trusted; anonymous views are dropped",
  { skip },
  async () => {
    const result = await storefrontProductViewed(auShop, {
      email: subscriber,
      product_id: "1",
    });
    assert.deepEqual(result, { success: true, accepted: false });
  },
);

test(
  "logged-in customers are identified through the signed customer id",
  { skip },
  async () => {
    let looked: string | null = null;
    const result = await storefrontProductViewed(
      nzShop,
      { product_id: "8226517582135", occurred_at: "2026-12-01T01:00:00Z" },
      {
        loggedInCustomerId: "42",
        lookupCustomer: async (id: string) => {
          looked = id;
          return {
            defaultEmailAddress: {
              emailAddress: subscriber.toUpperCase(),
              marketingState: "SUBSCRIBED",
            },
          };
        },
      },
    );
    assert.equal(looked, "gid://shopify/Customer/42");
    assert.deepEqual(result, { success: true, accepted: true });
    const unsubscribed = await storefrontProductViewed(
      nzShop,
      { product_id: "8226517582135", occurred_at: "2026-12-01T05:00:00Z" },
      {
        loggedInCustomerId: "42",
        lookupCustomer: async () => ({
          defaultEmailAddress: {
            emailAddress: subscriber,
            marketingState: "NOT_SUBSCRIBED",
          },
        }),
      },
    );
    assert.deepEqual(unsubscribed, { success: true, accepted: false });
  },
);

test(
  "flow runs carry the subscriber's order count for VIP milestone branches",
  { skip },
  async () => {
    const pool = getPool();
    await pool.query(
      "UPDATE email_subscriber SET properties = coalesce(properties,'{}'::jsonb) || '{\"order_count\":5,\"total_spent\":420.5}'::jsonb WHERE lower(email)=lower($1) AND store_id=$2",
      [subscriber, nzId],
    );
    const [flow] = await service.createEmailFlows([
      {
        id: `flow_vip_${suffix}`,
        name: "VIP thank-you",
        reentry_mode: "always",
        status: "active",
        steps: [],
        store_id: nzId,
        trigger_event: "order.placed",
        trigger_delay_hours: 0,
        trigger_conditions: [
          {
            field: "subscriber.order_count",
            operator: "in_list",
            value: "3,5,10",
          },
        ],
      },
    ]);
    const results = await service.triggerFlowsForEvent(
      "order.placed",
      subscriber,
      { store_id: nzId, order_id: `vip-${suffix}` },
      "marketing",
      `vip-event-${suffix}`,
    );
    const mine = results.find((r) => r.flowId === String(flow.id));
    assert.ok(mine && !mine.skipped, JSON.stringify(results));
    const run = (
      await pool.query(
        "SELECT data FROM pgboss.job WHERE data->>'flowId'=$1 ORDER BY created_on DESC LIMIT 1",
        [String(flow.id)],
      )
    ).rows[0].data;
    assert.equal(run.context.subscriber_order_count, 5);
    assert.equal(run.context.subscriber_total_spent, 420.5);
  },
);
