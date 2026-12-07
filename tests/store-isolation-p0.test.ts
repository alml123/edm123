import assert from "node:assert/strict";
import { after, test } from "node:test";

import { resolveCampaignSendAudience } from "../packages/core/dist/index.js";
import {
  createStore,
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
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

after(async () => {
  if (databaseUrl) {
    await getPool().end();
  }
});

test(
  "campaign send revision keeps the selected audience",
  { skip },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const storeId = await primaryStoreId();
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const templateId = `template_aud_${suffix}`;
    await service.createEmailTemplates([
      {
        _publish: true,
        html_content: "<p>Hi</p>",
        id: templateId,
        is_active: true,
        name: "Audience fixture",
        store_id: storeId,
        subject: "Hi",
      },
    ]);
    const vipTag = `vip_${suffix}`;
    for (const name of ["vip", "other-a", "other-b"]) {
      await service.subscribeWithStatus(`${name}-${suffix}@example.com`, {
        properties: name === "vip" ? { tags: [vipTag] } : {},
        source: "audience-test",
        store_id: storeId,
      });
    }
    const filter = { tags: [vipTag] };
    const [campaign] = await service.createEmailCampaigns([
      {
        name: "VIP only",
        status: "draft",
        store_id: storeId,
        subject: "VIP",
        subscriber_filter: filter,
        template_id: templateId,
      },
    ]);
    const revision = await service.ensureCampaignSendRevision(
      String(campaign.id),
    );
    assert.deepEqual(revision.audience_definition, filter);

    const resolved = resolveCampaignSendAudience({ campaign, revision });
    const recipients = await service.getFilteredSubscribers(resolved, storeId);
    assert.deepEqual(
      recipients.map((row) => row.email),
      [`vip-${suffix}@example.com`],
    );
  },
);

test(
  "order stats never leak between stores for the same email",
  { skip },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
    const nzShop = `iso-nz-${suffix}.myshopify.com`;
    const auShop = `iso-au-${suffix}.myshopify.com`;
    const nz = await createStore({ name: "Iso NZ", shopDomain: nzShop });
    const au = await createStore({ name: "Iso AU", shopDomain: auShop });
    const email = `shared-${suffix}@example.com`;
    for (const store of [nz, au]) {
      await service.subscribeWithStatus(email, {
        source: "isolation-test",
        store_id: store.id,
      });
    }
    await getPool().query(
      "INSERT INTO shopify_object(id,shop_domain,kind,external_id,payload,source_updated_at) VALUES($1,$2,'order',$3,$4,now())",
      [
        `iso_order_${suffix}`,
        nzShop,
        `gid://shopify/Order/${suffix}`,
        {
          createdAt: new Date().toISOString(),
          currentTotalPriceSet: {
            shopMoney: { amount: "199.00", currencyCode: "NZD" },
          },
          email,
        },
      ],
    );

    // Order webhooks/sync now always pass the shop's store.
    await service.recomputeSubscriberSpend({ email, storeId: nz.id });
    const [nzSub] = await service.listEmailSubscribers({
      email,
      store_id: nz.id,
    });
    const [auSub] = await service.listEmailSubscribers({
      email,
      store_id: au.id,
    });
    assert.equal((nzSub.properties as Record<string, unknown>).order_count, 1);
    assert.equal(
      (auSub.properties as Record<string, unknown> | null)?.order_count,
      undefined,
    );

    // Unscoped calls are refused.
    await assert.rejects(
      service.recomputeSubscriberSpend({ email } as never),
      /store_id is required/,
    );

    // A profile polluted by the old unscoped recompute heals on the next
    // full-store recompute.
    await getPool().query(
      `UPDATE email_subscriber SET properties = coalesce(properties, '{}'::jsonb) || '{"order_count":1,"total_spent":199,"currency":"NZD","last_order_at":"2026-12-01T00:00:00Z"}'::jsonb WHERE id=$1`,
      [auSub.id],
    );
    await service.recomputeSubscriberSpend({ storeId: au.id });
    const [healed] = await service.listEmailSubscribers({
      email,
      store_id: au.id,
    });
    const props = (healed.properties ?? {}) as Record<string, unknown>;
    assert.equal(props.order_count, undefined);
    assert.equal(props.total_spent, undefined);
    assert.equal(props.last_order_at, undefined);

    // The NZ profile keeps its real stats after its own full recompute.
    await service.recomputeSubscriberSpend({ storeId: nz.id });
    const [nzAfter] = await service.listEmailSubscribers({
      email,
      store_id: nz.id,
    });
    assert.equal(
      (nzAfter.properties as Record<string, unknown>).order_count,
      1,
    );
  },
);
