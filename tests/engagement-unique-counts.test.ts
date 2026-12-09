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

    // Engagement within 10s of the send counts as mailbox prefetch, so move
    // these sends an hour back (real people open later).
    await getPool().query(
      `update email_event set created_at = created_at - interval '1 hour'
       where event_type = 'sent' and campaign_id = $1`,
      [campaignId],
    );

    const analytics = await service.getCampaignAnalytics(campaignId);
    assert.equal(analytics.sent, 4);
    assert.equal(analytics.opened, 2);
    assert.equal(analytics.clicked, 2);
    assert.equal(analytics.open_rate, 50);
    assert.equal(analytics.click_rate, 50);
  },
);

test(
  "machine opens/clicks (prefetch, scanners, click bursts) are not counted",
  { skip: databaseUrl ? false : "TEST_DATABASE_URL is not configured" },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const storeId = await primaryStoreId();
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const templateId = `template_bot_${suffix}`;
    await service.createEmailTemplates([
      {
        _publish: true,
        html_content: "<p>Hi</p>",
        id: templateId,
        is_active: true,
        name: "Bot fixture",
        store_id: storeId,
        subject: "Hi",
      },
    ]);
    const [campaign] = await service.createEmailCampaigns([
      {
        name: "Bots",
        status: "draft",
        store_id: storeId,
        subject: "Hi",
        subscriber_filter: { audience_mode: "all" },
        template_id: templateId,
      },
    ]);
    const campaignId = String(campaign.id);
    const log = (
      who: string,
      type: "sent" | "opened" | "clicked",
      eventId: string,
      metadata: Record<string, unknown> = {},
    ) =>
      service.logEmailEvent({
        campaign_id: campaignId,
        event_type: type,
        message_id: `msg-${who}-${suffix}`,
        metadata,
        provider_event_id: `${eventId}-${suffix}`,
        subscriber_email: `${who}@example.com`,
      });
    const shift = (who: string, type: string, seconds: number) =>
      getPool().query(
        `update email_event set created_at = created_at + make_interval(secs => $1)
         where message_id = $2 and event_type = $3`,
        [seconds, `msg-${who}-${suffix}`, type],
      );

    // gmail: pixel fetched 1s after the send (prefetch on receipt) only.
    await log("gmail", "sent", "gmail-sent");
    await log("gmail", "opened", "gmail-open");
    // human: opened 20 minutes after the send, clicked one link.
    await log("human", "sent", "human-sent");
    await log("human", "opened", "human-open");
    await log("human", "clicked", "human-click");
    await shift("human", "sent", -1200);
    // scanner: every link "clicked" within a second, a minute after send.
    await log("scanner", "sent", "scanner-sent");
    for (const n of [1, 2, 3, 4]) {
      await log("scanner", "clicked", `scanner-click-${n}`);
    }
    await shift("scanner", "sent", -60);
    // flagged: open flagged by user agent; legacy implied open.
    await log("flagged", "sent", "flagged-sent");
    await log("flagged", "opened", "flagged-open", {
      machine: "security_scanner",
    });
    await log("flagged", "opened", "flagged-implied", {
      source: "click_implied_open",
    });
    await shift("flagged", "sent", -3600);
    // mpp: Apple Mail Privacy Protection open still counts (like Klaviyo).
    await log("mpp", "sent", "mpp-sent");
    await log("mpp", "opened", "mpp-open", { machine: "apple_mpp" });
    await shift("mpp", "sent", -3600);

    const analytics = await service.getCampaignAnalytics(campaignId);
    assert.equal(analytics.sent, 5);
    assert.equal(analytics.opened, 2); // human + mpp
    assert.equal(analytics.clicked, 1); // human only
  },
);
