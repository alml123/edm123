import assert from "node:assert/strict";
import { after, test } from "node:test";

import {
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

after(async () => {
  if (databaseUrl) {
    await getPool().end();
  }
});

test(
  "campaign open/click rates count each delivered message once",
  { skip: databaseUrl ? false : "TEST_DATABASE_URL is not configured" },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const storeId = await primaryStoreId();
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const templateId = `template_eng_${suffix}`;
    await service.createEmailTemplates([
      {
        _publish: true,
        html_content: "<p>Hi</p>",
        id: templateId,
        is_active: true,
        name: "Engagement fixture",
        store_id: storeId,
        subject: "Hi",
      },
    ]);
    const [campaign] = await service.createEmailCampaigns([
      {
        name: "Engagement",
        status: "draft",
        store_id: storeId,
        subject: "Hi",
        subscriber_filter: { audience_mode: "all" },
        template_id: templateId,
      },
    ]);
    const campaignId = String(campaign.id);
    const log = (
      email: string,
      messageId: string,
      type: "sent" | "opened" | "clicked",
      eventId: string,
    ) =>
      service.logEmailEvent({
        campaign_id: campaignId,
        event_type: type,
        message_id: messageId,
        provider_event_id: `${eventId}-${suffix}`,
        subscriber_email: email,
      });

    // A: sent, opened via pixel and twice via Resend, clicked 2 links.
    await log("a@example.com", `msg-a-${suffix}`, "sent", "a-sent");
    await log("a@example.com", `msg-a-${suffix}`, "opened", "a-pixel");
    await log("a@example.com", `msg-a-${suffix}`, "opened", "a-resend-1");
    await log("a@example.com", `msg-a-${suffix}`, "opened", "a-resend-2");
    await log("a@example.com", `msg-a-${suffix}`, "clicked", "a-click-1");
    await log("a@example.com", `msg-a-${suffix}`, "clicked", "a-click-2");
    // B: sent, images blocked, clicked once (click implies open).
    await log("b@example.com", `msg-b-${suffix}`, "sent", "b-sent");
    await log("b@example.com", `msg-b-${suffix}`, "clicked", "b-click");
    // C: sent only. D: sent only.
    await log("c@example.com", `msg-c-${suffix}`, "sent", "c-sent");
    await log("d@example.com", `msg-d-${suffix}`, "sent", "d-sent");

    const analytics = await service.getCampaignAnalytics(campaignId);
    assert.equal(analytics.sent, 4);
    assert.equal(analytics.opened, 2);
    assert.equal(analytics.clicked, 2);
    assert.equal(analytics.open_rate, 50);
    assert.equal(analytics.click_rate, 50);
  },
);
