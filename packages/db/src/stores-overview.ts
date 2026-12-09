import { sql } from "drizzle-orm";

import { getRevenueAttributionReport } from "./attribution.js";
import { readSavedStoreBrandKit } from "./brand-kit.js";
import { getDb } from "./client.js";
import { getStoreHealth } from "./ops.js";
import type { MessagingService } from "./service.js";
import { listStores } from "./stores.js";

/**
 * Cross-store overview: one row per store, every number computed with that
 * store's own scope (the same per-store functions each store page uses).
 * Nothing here is ever summed across stores except where the UI groups by
 * currency, so NZ / AU / Matchá stay isolated by construction.
 */
export interface StoreOverviewRow {
  store: {
    id: string;
    name: string;
    shop_domain: string | null;
    logo_url: string;
    brand_color: string | null;
    delivery_enabled: boolean;
    shopify_connected: boolean;
  };
  audience: {
    subscribers: number;
    active_subscribers: number;
    new_subscribed: number;
    unsubscribed: number;
    net: number;
  };
  email: {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    open_rate: number;
    click_rate: number;
    bounce_rate: number;
    complaint_rate: number;
  };
  revenue: {
    currency: string;
    attributed_revenue: number;
    attributed_orders: number;
    campaign_revenue: number;
    flow_revenue: number;
    store_revenue: number;
    store_orders: number;
    share_of_store_revenue: number;
    revenue_per_email: number;
  };
  activity: {
    active_flows: number;
    campaigns_sent: number;
    last_campaign_sent_at: string | null;
  };
  health: {
    paused: boolean;
    sent_24h: number;
    daily_cap: number;
    bounced_24h: number;
    complained_24h: number;
    failed_deliveries_24h: number;
    status: "ok" | "warning" | "critical" | "paused";
  };
  error: string | null;
}

export interface StoresOverview {
  generated_at: string;
  range: { from: string; to: string; days: number };
  stores: StoreOverviewRow[];
  totals_by_currency: Array<{
    currency: string;
    stores: number;
    attributed_revenue: number;
    store_revenue: number;
    attributed_orders: number;
  }>;
  totals: {
    stores: number;
    active_subscribers: number;
    sent: number;
    clicked: number;
  };
}

function rows<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? (result as T[])) as T[];
}

async function storeActivity(storeId: string, from: Date, to: Date) {
  const db = getDb();
  const [flows] = rows<{ active: number }>(
    await db.execute(sql`
      select count(*)::int as active
      from email_flow
      where store_id = ${storeId} and deleted_at is null and status = 'active'
    `),
  );
  const [campaigns] = rows<{ sent: number; last_sent: string | null }>(
    await db.execute(sql`
      select
        count(*) filter (
          where sent_at >= ${from.toISOString()} and sent_at < ${to.toISOString()}
        )::int as sent,
        max(sent_at)::text as last_sent
      from email_campaign
      where store_id = ${storeId} and deleted_at is null and sent_at is not null
    `),
  );
  return {
    active_flows: flows?.active ?? 0,
    campaigns_sent: campaigns?.sent ?? 0,
    last_campaign_sent_at: campaigns?.last_sent
      ? new Date(campaigns.last_sent).toISOString()
      : null,
  };
}

function healthStatus(input: {
  paused: boolean;
  sent: number;
  bounced: number;
  complained: number;
  failed: number;
}): StoreOverviewRow["health"]["status"] {
  if (input.paused) return "paused";
  const bounceRate = input.sent ? input.bounced / input.sent : 0;
  const complaintRate = input.sent ? input.complained / input.sent : 0;
  if (
    (input.sent >= 50 && bounceRate >= 0.05) ||
    (input.sent >= 50 && complaintRate >= 0.003)
  )
    return "critical";
  if (
    input.failed > 0 ||
    (input.sent >= 50 && bounceRate >= 0.02) ||
    (input.sent >= 50 && complaintRate >= 0.001)
  )
    return "warning";
  return "ok";
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export async function getStoresOverview(
  service: MessagingService,
  input: { from: Date; to: Date },
): Promise<StoresOverview> {
  const [stores, health] = await Promise.all([
    listStores(),
    getStoreHealth(24),
  ]);
  const kits = new Map(
    await Promise.all(
      stores.map(
        async (store) =>
          [
            store.id,
            await readSavedStoreBrandKit(store.id).catch(() => null),
          ] as const,
      ),
    ),
  );
  const healthById = new Map(health.map((row) => [row.store_id, row]));
  const days = Math.max(
    1,
    Math.round((input.to.getTime() - input.from.getTime()) / 86_400_000),
  );

  const result: StoreOverviewRow[] = await Promise.all(
    stores.map(async (store): Promise<StoreOverviewRow> => {
      const h = healthById.get(store.id);
      const base: StoreOverviewRow = {
        store: {
          id: store.id,
          name: store.name || store.merchant?.storeName || store.id,
          shop_domain: store.shopDomain,
          logo_url: store.merchant?.logoUrl ?? "",
          brand_color: kits.get(store.id)?.primary_color ?? null,
          delivery_enabled: store.deliveryEnabled,
          shopify_connected: store.shopifyConnectorActive,
        },
        audience: {
          subscribers: 0,
          active_subscribers: 0,
          new_subscribed: 0,
          unsubscribed: 0,
          net: 0,
        },
        email: {
          sent: 0,
          delivered: 0,
          opened: 0,
          clicked: 0,
          open_rate: 0,
          click_rate: 0,
          bounce_rate: 0,
          complaint_rate: 0,
        },
        revenue: {
          currency: "",
          attributed_revenue: 0,
          attributed_orders: 0,
          campaign_revenue: 0,
          flow_revenue: 0,
          store_revenue: 0,
          store_orders: 0,
          share_of_store_revenue: 0,
          revenue_per_email: 0,
        },
        activity: {
          active_flows: 0,
          campaigns_sent: 0,
          last_campaign_sent_at: null,
        },
        health: {
          paused: h?.paused ?? false,
          sent_24h: h?.sent_24h ?? 0,
          daily_cap: h?.daily_cap ?? 0,
          bounced_24h: h?.bounced_24h ?? 0,
          complained_24h: h?.complained_24h ?? 0,
          failed_deliveries_24h: h?.failed_deliveries_24h ?? 0,
          status: healthStatus({
            paused: h?.paused ?? false,
            sent: h?.sent_24h ?? 0,
            bounced: h?.bounced_24h ?? 0,
            complained: h?.complained_24h ?? 0,
            failed: h?.failed_deliveries_24h ?? 0,
          }),
        },
        error: null,
      };
      try {
        const [stats, deliverability, attribution, activity] =
          await Promise.all([
            service.getDashboardStats(store.id),
            service.getDeliverabilityAnalytics({
              from: input.from,
              storeId: store.id,
              to: input.to,
              domainLimit: 1,
            }),
            getRevenueAttributionReport({
              from: input.from,
              storeId: store.id,
              to: input.to,
            }),
            storeActivity(store.id, input.from, input.to),
          ]);
        const totals = deliverability.totals as {
          sent: number;
          delivered: number;
          opened: number;
          clicked: number;
          open_rate: number;
          click_rate: number;
          bounce_rate: number;
          complaint_rate: number;
        };
        base.audience = {
          subscribers: stats.subscribers ?? 0,
          active_subscribers: stats.active_subscribers ?? 0,
          new_subscribed: deliverability.audience.totals.subscribed,
          unsubscribed: deliverability.audience.totals.unsubscribed,
          net: deliverability.audience.totals.net,
        };
        base.email = {
          sent: totals.sent,
          delivered: totals.delivered,
          opened: totals.opened,
          clicked: totals.clicked,
          open_rate: totals.open_rate,
          click_rate: totals.click_rate,
          bounce_rate: totals.bounce_rate,
          complaint_rate: totals.complaint_rate,
        };
        const t = attribution.totals;
        base.revenue = {
          currency: attribution.currency,
          attributed_revenue: round2(t.attributed_revenue),
          attributed_orders: t.attributed_orders,
          campaign_revenue: round2(t.campaign_revenue),
          flow_revenue: round2(t.flow_revenue),
          store_revenue: round2(t.store_revenue),
          store_orders: t.store_orders,
          share_of_store_revenue: t.share_of_store_revenue,
          revenue_per_email: totals.sent
            ? round2(t.attributed_revenue / totals.sent)
            : 0,
        };
        base.activity = activity;
      } catch (error) {
        base.error = error instanceof Error ? error.message : String(error);
      }
      return base;
    }),
  );

  const byCurrency = new Map<
    string,
    StoresOverview["totals_by_currency"][number]
  >();
  for (const row of result) {
    if (!row.revenue.currency) continue;
    const bucket = byCurrency.get(row.revenue.currency) ?? {
      currency: row.revenue.currency,
      stores: 0,
      attributed_revenue: 0,
      store_revenue: 0,
      attributed_orders: 0,
    };
    bucket.stores += 1;
    bucket.attributed_revenue = round2(
      bucket.attributed_revenue + row.revenue.attributed_revenue,
    );
    bucket.store_revenue = round2(
      bucket.store_revenue + row.revenue.store_revenue,
    );
    bucket.attributed_orders += row.revenue.attributed_orders;
    byCurrency.set(row.revenue.currency, bucket);
  }

  return {
    generated_at: new Date().toISOString(),
    range: {
      from: input.from.toISOString(),
      to: input.to.toISOString(),
      days,
    },
    stores: result,
    totals_by_currency: [...byCurrency.values()].sort(
      (a, b) => b.attributed_revenue - a.attributed_revenue,
    ),
    totals: {
      stores: result.length,
      active_subscribers: result.reduce(
        (sum, row) => sum + row.audience.active_subscribers,
        0,
      ),
      sent: result.reduce((sum, row) => sum + row.email.sent, 0),
      clicked: result.reduce((sum, row) => sum + row.email.clicked, 0),
    },
  };
}
