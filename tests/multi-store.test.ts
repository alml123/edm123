import assert from "node:assert/strict";
import test from "node:test";
import {
  storeCreateSchema,
  storeIntegrationSchema,
} from "../packages/core/dist/stores.js";

test("store create schema accepts a named store and optional myshopify domain", () => {
  assert.equal(storeCreateSchema.parse({ name: "Auckland" }).name, "Auckland");
  assert.equal(
    storeCreateSchema.parse({
      name: "Kuka",
      shopDomain: "kuka-demo.myshopify.com",
    }).shopDomain,
    "kuka-demo.myshopify.com",
  );
  assert.throws(() =>
    storeCreateSchema.parse({
      name: "Bad",
      shopDomain: "not-a-shop.com",
    }),
  );
});

test("store integration schema keeps Resend and Shopify keys per store", () => {
  const parsed = storeIntegrationSchema.parse({
    shopDomain: "alpha.myshopify.com",
    shopifyClientId: "client-id-123456",
    shopifyClientSecret: "client-secret-123456",
    resendApiKey: "re_test_key_abcdefghij",
    resendWebhookSecret: "whsec_test_secret_123",
  });
  assert.equal(parsed.shopDomain, "alpha.myshopify.com");
  assert.equal(parsed.resendApiKey, "re_test_key_abcdefghij");
  assert.throws(() =>
    storeIntegrationSchema.parse({
      cloudinaryCloudName: "should-not-be-here",
    }),
  );
});

test("messaging tables declare store_id in the drizzle schema", async () => {
  const schema = await import("../packages/db/dist/schema.js");
  assert.ok(schema.emailSubscribers.storeId);
  assert.ok(schema.emailCampaigns.storeId);
  assert.ok(schema.emailFlows.storeId);
  assert.ok(schema.emailSegments.storeId);
  assert.ok(schema.emailTemplates.storeId);
  assert.ok(schema.signupForms.storeId);
});
