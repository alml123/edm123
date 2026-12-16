/**
 * Revenue attribution: ties each Shopify order to the email that led to it.
 *
 * Model (deliberately strict, so the number can be trusted):
 * - Only HUMAN clicks count. Opens never count (Apple MPP / Gmail prefetch
 *   make opens meaningless for money), and machine clicks are excluded with
 *   the same rules as every engagement report (humanEngagementSql).
 * - Last human click wins, within ATTRIBUTION_WINDOW_DAYS before the order.
 * - Discount-code fallback: an order with NO qualifying click is still
 *   credited when it redeemed a code that an email carried, and that email
 *   was sent to the same person by the same store within the window. A code
 *   matches when it is printed in upper case, as a whole token, in the sent
 *   template (static codes such as WELCOME10) or is the unique code Ermes
 *   generated for that flow run
 *   (email_discount_code). The latest matching send wins. These rows have
 *   model = 'discount_code' and no click; reports show them separately.
 * - Click and order must belong to the SAME store: the clicked email's
 *   campaign or flow run must be owned by the order's store. A customer on
 *   both NZ and AU lists who clicks an NZ email and buys in AU is not
 *   attributed to anything (hard store isolation).
 * - Cancelled and test orders, and orders without an email, never count.
 *   Revenue is Shopify's currentTotalPriceSet (net of refunds/edits).
 *
 * Results are materialized in email_attribution so admin pages read them
 * instantly. They are refreshed in real time when an order webhook/sync
 * lands, and swept every 10 minutes by the worker (catches cancellations,
 * refunds and anything a webhook missed).
 */
import { sql } from "drizzle-orm";

import { getDb } from "./client.js";
import { humanEngagementSql } from "./engagement-sql.js";
import { storeRow, storeRowByShopDomain } from "./stores.js";

export const ATTRIBUTION_WINDOW_DAYS = 5;
export const ATTRIBUTION_MODEL = "last_human_click";
export const DISCOUNT_CODE_MODEL = "discount_code";
/** How far back the periodic sweep re-checks orders. */
export const ATTRIBUTION_SWEEP_DAYS = 60;

function rows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? (value as T[]) : [];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface AttributionRunResult {
  attributed: number;
  removed: number;
  scanned: number;
}

/**
 * Recompute attribution for one store's orders: either specific Shopify
 * order ids (real time) or every order created since `since` (sweep).
 * Idempotent; never touches another store's rows.
 */
export async function attributeStoreOrders(input: {
  orderIds?: string[];
  since?: Date;
  storeId: string;
}): Promise<AttributionRunResult> {
  const store = await storeRow(input.storeId);
  const shopDomain = store.shop_domain;
  if (!shopDomain) return { attributed: 0, removed: 0, scanned: 0 };
  const orderIds = (input.orderIds ?? []).filter(Boolean).map(String);
  if (!input.since && !orderIds.length) {
    return { attributed: 0, removed: 0, scanned: 0 };
  }
  const scope = orderIds.length
    ? sql`and o.external_id in (${sql.join(
        orderIds.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql`and (o.payload->>'createdAt')::timestamptz >= ${input.since!.toISOString()}`;
  const storeId = input.storeId;
  const window = sql.raw(`interval '${ATTRIBUTION_WINDOW_DAYS} days'`);

  const result = await getDb().execute(sql`
    with scoped as (
      select
        o.external_id as order_id,
        o.payload->>'name' as order_name,
        lower(trim(coalesce(o.payload->>'email', ''))) as email,
        (o.payload->>'createdAt')::timestamptz as order_at,
        nullif(o.payload->'currentTotalPriceSet'->'shopMoney'->>'amount', '')::numeric as amount,
        coalesce(
          o.payload->'currentTotalPriceSet'->'shopMoney'->>'currencyCode',
          o.payload->>'currencyCode'
        ) as currency,
        (
          o.payload->>'cancelledAt' is not null
          or coalesce(o.payload->>'test', 'false') = 'true'
        ) as excluded,
        case
          when jsonb_typeof(o.payload->'discountCodes') = 'array'
            then o.payload->'discountCodes'
          else '[]'::jsonb
        end as discount_codes
      from shopify_object o
      where o.kind = 'order'
        and o.shop_domain = ${shopDomain}
        and o.payload->>'createdAt' is not null
        ${scope}
    ),
    picked as (
      select o.*, t.*
      from scoped o
      inner join lateral (
        select
          e.id as click_event_id,
          e.created_at as clicked_at,
          left(e.metadata->>'click_url', 2000) as click_url,
          e.message_id,
          c.id as campaign_id,
          r.flow_id,
          r.id as flow_run_id,
          e.flow_step_key,
          e.template_id
        from email_event e
        left join email_campaign c
          on c.id = coalesce(nullif(e.campaign_id, ''), nullif(e.metadata->>'campaign_id', ''))
          and c.store_id = ${storeId}
        left join email_flow_run r
          on r.id = e.flow_run_id
          and r.store_id = ${storeId}
          and r.deleted_at is null
        where e.event_type = 'clicked'
          and e.deleted_at is null
          and e.subscriber_email = o.email
          and e.created_at <= o.order_at
          and e.created_at > o.order_at - ${window}
          and (c.id is not null or r.id is not null)
          and ${humanEngagementSql("e")}
        order by e.created_at desc
        limit 1
      ) t on true
      where not o.excluded
        and o.email <> ''
        and coalesce(o.amount, 0) > 0
    ),
    code_picked as (
      select o.*, t.*
      from scoped o
      inner join lateral (
        select
          e.id as sent_event_id,
          e.created_at as sent_at,
          e.message_id,
          c.id as campaign_id,
          r.flow_id,
          r.id as flow_run_id,
          e.flow_step_key,
          e.template_id,
          m.code as discount_code
        from email_event e
        left join email_campaign c
          on c.id = coalesce(nullif(e.campaign_id, ''), nullif(e.metadata->>'campaign_id', ''))
          and c.store_id = ${storeId}
        left join email_flow_run r
          on r.id = e.flow_run_id
          and r.store_id = ${storeId}
          and r.deleted_at is null
        left join email_template tpl
          on tpl.id = e.template_id
          and tpl.store_id = ${storeId}
        left join email_template_version tv
          on tv.id = e.template_version_id
          and tv.template_id = e.template_id
        inner join lateral (
          select upper(trim(d.code)) as code
          from jsonb_array_elements_text(o.discount_codes) as d(code)
          where trim(d.code) ~ '^[A-Za-z0-9_-]{3,64}$'
            and (
              (
                r.id is not null
                and exists (
                  select 1
                  from email_discount_code dc
                  where dc.flow_run_id = r.id
                    and dc.deleted_at is null
                    and upper(dc.code) = upper(trim(d.code))
                )
              )
              -- Static code printed in the email. Case-sensitive on the
              -- code's upper-case form, as a whole token, so ordinary words
              -- ("Welcome") never match a code ("WELCOME").
              or (
                coalesce(tv.compiled_html, tpl.html_content, '') || ' ' ||
                coalesce(tv.compiled_text, tpl.text_content, '') || ' ' ||
                coalesce(tv.subject, tpl.subject, '') || ' ' ||
                coalesce(tv.preview_text, tpl.preview_text, '')
              ) ~ ('(^|[^A-Za-z0-9_-])' || upper(trim(d.code)) || '($|[^A-Za-z0-9_-])')
            )
          limit 1
        ) m on true
        where e.event_type = 'sent'
          and e.deleted_at is null
          and e.subscriber_email = o.email
          and e.created_at <= o.order_at
          and e.created_at > o.order_at - ${window}
          and (c.id is not null or r.id is not null)
        order by e.created_at desc
        limit 1
      ) t on true
      where not o.excluded
        and o.email <> ''
        and coalesce(o.amount, 0) > 0
        and jsonb_array_length(o.discount_codes) > 0
        and o.order_id not in (select order_id from picked)
    ),
    final as (
      select
        order_id, order_name, order_at, amount, currency, email,
        click_event_id, clicked_at, click_url, message_id,
        campaign_id, flow_id, flow_run_id, flow_step_key, template_id,
        null::text as discount_code, null::timestamptz as email_sent_at,
        ${ATTRIBUTION_MODEL}::text as model
      from picked
      union all
      select
        order_id, order_name, order_at, amount, currency, email,
        null::text, null::timestamptz, null::text, message_id,
        campaign_id, flow_id, flow_run_id, flow_step_key, template_id,
        discount_code, sent_at,
        ${DISCOUNT_CODE_MODEL}::text
      from code_picked
    ),
    upserted as (
      insert into email_attribution (
        store_id, order_id, order_name, order_created_at, revenue, currency,
        customer_email, click_event_id, clicked_at, click_url, message_id,
        campaign_id, flow_id, flow_run_id, flow_step_key, template_id,
        discount_code, email_sent_at,
        model, window_days, computed_at
      )
      select
        ${storeId}, order_id, order_name, order_at, round(amount, 2), currency,
        email, click_event_id, clicked_at, click_url, message_id,
        campaign_id, flow_id, flow_run_id, flow_step_key, template_id,
        discount_code, email_sent_at,
        model, ${ATTRIBUTION_WINDOW_DAYS}, now()
      from final
      on conflict (store_id, order_id) do update set
        order_name = excluded.order_name,
        order_created_at = excluded.order_created_at,
        revenue = excluded.revenue,
        currency = excluded.currency,
        customer_email = excluded.customer_email,
        click_event_id = excluded.click_event_id,
        clicked_at = excluded.clicked_at,
        click_url = excluded.click_url,
        message_id = excluded.message_id,
        campaign_id = excluded.campaign_id,
        flow_id = excluded.flow_id,
        flow_run_id = excluded.flow_run_id,
        flow_step_key = excluded.flow_step_key,
        template_id = excluded.template_id,
        discount_code = excluded.discount_code,
        email_sent_at = excluded.email_sent_at,
        model = excluded.model,
        window_days = excluded.window_days,
        computed_at = excluded.computed_at
      returning order_id
    ),
    removed as (
      delete from email_attribution a
      where a.store_id = ${storeId}
        and a.order_id in (select order_id from scoped)
        and a.order_id not in (select order_id from final)
      returning a.order_id
    )
    select
      (select count(*) from scoped)::int as scanned,
      (select count(*) from upserted)::int as attributed,
      (select count(*) from removed)::int as removed
  `);
  const row = rows<AttributionRunResult>(result)[0];
  return {
    attributed: Number(row?.attributed ?? 0),
    removed: Number(row?.removed ?? 0),
    scanned: Number(row?.scanned ?? 0),
  };
}

/**
 * Make the Shopify connector re-import this store's orders (its normal
 * 60-day window) on its next sync pass, e.g. after ORDER_FIELDS gained a
 * field such as discountCodes. Read-only towards Shopify; touches only this
 * store's connector cursor. The attribution sweep then recomputes.
 */
export async function resyncStoreOrders(storeId: string): Promise<boolean> {
  const store = await storeRow(storeId);
  if (!store.shop_domain) return false;
  const result = await getDb().execute(sql`
    update shopify_connector
    set cursors = coalesce(cursors, '{}'::jsonb) - 'orders', updated_at = now()
    where shop_domain = ${store.shop_domain}
    returning shop_domain
  `);
  return rows(result).length > 0;
}

/**
 * Real-time hook for the Shopify connector: attribute these orders of this
 * shop. Unknown shops are skipped (never defaulted to another store).
 */
export async function attributeShopOrders(
  shopDomain: string,
  orderIds: string[],
): Promise<AttributionRunResult | null> {
  const store = await storeRowByShopDomain(shopDomain);
  if (!store) return null;
  return attributeStoreOrders({ orderIds, storeId: store.id });
}

export interface RevenueAttributionReport {
  by_campaign: Array<{
    campaign_id: string;
    name: string;
    orders: number;
    revenue: number;
    revenue_per_recipient: number;
    sent: number;
    sent_at: string | null;
    status: string | null;
  }>;
  by_flow: Array<{
    flow_id: string;
    name: string;
    orders: number;
    revenue: number;
    status: string | null;
  }>;
  by_flow_step: Array<{
    flow_id: string;
    flow_name: string;
    orders: number;
    revenue: number;
    step_key: string | null;
    template_id: string | null;
    template_name: string | null;
  }>;
  currency: string;
  daily: Array<{
    attributed_revenue: number;
    date: string;
    store_revenue: number;
  }>;
  last_computed_at: string | null;
  model: string;
  range: { from: string; to: string };
  recent_orders: Array<{
    attribution: "click" | "discount_code";
    campaign_id: string | null;
    click_url: string | null;
    /** Click time, or for discount-code rows the matching email's send time. */
    clicked_at: string;
    discount_code: string | null;
    customer_email: string;
    flow_id: string | null;
    flow_step_key: string | null;
    hours_to_purchase: number;
    order_at: string;
    order_id: string;
    order_name: string | null;
    revenue: number;
    source_name: string;
    source_type: "campaign" | "flow";
    template_name: string | null;
  }>;
  timezone: string;
  totals: {
    attributed_orders: number;
    attributed_revenue: number;
    campaign_revenue: number;
    click_orders: number;
    click_revenue: number;
    code_orders: number;
    code_revenue: number;
    flow_revenue: number;
    share_of_store_revenue: number;
    store_orders: number;
    store_revenue: number;
  };
  window_days: number;
}

const REPORT_TZ = "Pacific/Auckland";

/** Admin report for one store and date range (orders created in range). */
export async function getRevenueAttributionReport(input: {
  from: Date;
  storeId: string;
  to: Date;
}): Promise<RevenueAttributionReport> {
  const db = getDb();
  const store = await storeRow(input.storeId);
  const storeId = input.storeId;
  const from = input.from.toISOString();
  const to = input.to.toISOString();
  const shopDomain = store.shop_domain ?? "";

  const storeTotals = rows<{
    currency: string | null;
    orders: number;
    revenue: number;
  }>(
    await db.execute(sql`
      select
        count(*)::int as orders,
        coalesce(sum(nullif(payload->'currentTotalPriceSet'->'shopMoney'->>'amount', '')::numeric), 0)::float as revenue,
        max(payload->'currentTotalPriceSet'->'shopMoney'->>'currencyCode') as currency
      from shopify_object
      where kind = 'order'
        and shop_domain = ${shopDomain}
        and payload->>'cancelledAt' is null
        and coalesce(payload->>'test', 'false') <> 'true'
        and (payload->>'createdAt')::timestamptz >= ${from}
        and (payload->>'createdAt')::timestamptz < ${to}
    `),
  )[0];

  const attrTotals = rows<{
    campaign_revenue: number;
    code_orders: number;
    code_revenue: number;
    currency: string | null;
    flow_revenue: number;
    last_computed_at: string | null;
    orders: number;
    revenue: number;
  }>(
    await db.execute(sql`
      select
        count(*)::int as orders,
        coalesce(sum(revenue), 0)::float as revenue,
        coalesce(sum(revenue) filter (where campaign_id is not null), 0)::float as campaign_revenue,
        coalesce(sum(revenue) filter (where campaign_id is null and flow_id is not null), 0)::float as flow_revenue,
        (count(*) filter (where model = ${DISCOUNT_CODE_MODEL}))::int as code_orders,
        coalesce(sum(revenue) filter (where model = ${DISCOUNT_CODE_MODEL}), 0)::float as code_revenue,
        max(currency) as currency,
        max(computed_at)::text as last_computed_at
      from email_attribution
      where store_id = ${storeId}
        and order_created_at >= ${from}
        and order_created_at < ${to}
    `),
  )[0];

  const byCampaign = rows<{
    campaign_id: string;
    name: string | null;
    orders: number;
    revenue: number;
    sent: number | null;
    sent_at: string | null;
    status: string | null;
  }>(
    await db.execute(sql`
      select
        a.campaign_id,
        c.name,
        c.status::text as status,
        c.sent_at::text as sent_at,
        c.sent_count as sent,
        count(*)::int as orders,
        sum(a.revenue)::float as revenue
      from email_attribution a
      left join email_campaign c on c.id = a.campaign_id and c.store_id = a.store_id
      where a.store_id = ${storeId}
        and a.campaign_id is not null
        and a.order_created_at >= ${from}
        and a.order_created_at < ${to}
      group by a.campaign_id, c.name, c.status, c.sent_at, c.sent_count
      order by revenue desc
    `),
  );

  const byFlow = rows<{
    flow_id: string;
    name: string | null;
    orders: number;
    revenue: number;
    status: string | null;
  }>(
    await db.execute(sql`
      select
        a.flow_id,
        f.name,
        f.status::text as status,
        count(*)::int as orders,
        sum(a.revenue)::float as revenue
      from email_attribution a
      left join email_flow f on f.id = a.flow_id and f.store_id = a.store_id
      where a.store_id = ${storeId}
        and a.campaign_id is null
        and a.flow_id is not null
        and a.order_created_at >= ${from}
        and a.order_created_at < ${to}
      group by a.flow_id, f.name, f.status
      order by revenue desc
    `),
  );

  const byStep = rows<{
    flow_id: string;
    flow_name: string | null;
    orders: number;
    revenue: number;
    step_key: string | null;
    template_id: string | null;
    template_name: string | null;
  }>(
    await db.execute(sql`
      select
        a.flow_id,
        f.name as flow_name,
        a.flow_step_key as step_key,
        a.template_id,
        t.name as template_name,
        count(*)::int as orders,
        sum(a.revenue)::float as revenue
      from email_attribution a
      left join email_flow f on f.id = a.flow_id and f.store_id = a.store_id
      left join email_template t on t.id = a.template_id and t.store_id = a.store_id
      where a.store_id = ${storeId}
        and a.campaign_id is null
        and a.flow_id is not null
        and a.order_created_at >= ${from}
        and a.order_created_at < ${to}
      group by a.flow_id, f.name, a.flow_step_key, a.template_id, t.name
      order by revenue desc
    `),
  );

  const daily = rows<{
    attributed_revenue: number;
    date: string;
    store_revenue: number;
  }>(
    await db.execute(sql`
      with store_days as (
        select
          to_char(((payload->>'createdAt')::timestamptz at time zone ${REPORT_TZ})::date, 'YYYY-MM-DD') as date,
          sum(nullif(payload->'currentTotalPriceSet'->'shopMoney'->>'amount', '')::numeric)::float as revenue
        from shopify_object
        where kind = 'order'
          and shop_domain = ${shopDomain}
          and payload->>'cancelledAt' is null
          and coalesce(payload->>'test', 'false') <> 'true'
          and (payload->>'createdAt')::timestamptz >= ${from}
          and (payload->>'createdAt')::timestamptz < ${to}
        group by 1
      ),
      attr_days as (
        select
          to_char((order_created_at at time zone ${REPORT_TZ})::date, 'YYYY-MM-DD') as date,
          sum(revenue)::float as revenue
        from email_attribution
        where store_id = ${storeId}
          and order_created_at >= ${from}
          and order_created_at < ${to}
        group by 1
      )
      select
        coalesce(s.date, a.date) as date,
        coalesce(s.revenue, 0)::float as store_revenue,
        coalesce(a.revenue, 0)::float as attributed_revenue
      from store_days s
      full outer join attr_days a on a.date = s.date
      order by 1
    `),
  );

  const recent = rows<{
    campaign_id: string | null;
    campaign_name: string | null;
    click_url: string | null;
    clicked_at: string | null;
    discount_code: string | null;
    email_sent_at: string | null;
    model: string;
    customer_email: string;
    flow_id: string | null;
    flow_name: string | null;
    flow_step_key: string | null;
    order_at: string;
    order_id: string;
    order_name: string | null;
    revenue: number;
    template_name: string | null;
  }>(
    await db.execute(sql`
      select
        a.order_id,
        a.order_name,
        a.order_created_at as order_at,
        a.revenue::float as revenue,
        a.customer_email,
        a.clicked_at,
        a.click_url,
        a.discount_code,
        a.email_sent_at,
        a.model,
        a.campaign_id,
        c.name as campaign_name,
        a.flow_id,
        f.name as flow_name,
        a.flow_step_key,
        t.name as template_name
      from email_attribution a
      left join email_campaign c on c.id = a.campaign_id and c.store_id = a.store_id
      left join email_flow f on f.id = a.flow_id and f.store_id = a.store_id
      left join email_template t on t.id = a.template_id and t.store_id = a.store_id
      where a.store_id = ${storeId}
        and a.order_created_at >= ${from}
        and a.order_created_at < ${to}
      order by a.order_created_at desc
      limit 50
    `),
  );

  const storeRevenue = Number(storeTotals?.revenue ?? 0);
  const attributedRevenue = Number(attrTotals?.revenue ?? 0);
  const currency =
    attrTotals?.currency ||
    storeTotals?.currency ||
    (shopDomain.endsWith(".com.au") ? "AUD" : "NZD");
  const iso = (value: unknown) =>
    value ? new Date(String(value)).toISOString() : "";

  return {
    by_campaign: byCampaign.map((row) => {
      const sent = Number(row.sent ?? 0);
      const revenue = round2(Number(row.revenue ?? 0));
      return {
        campaign_id: row.campaign_id,
        name: row.name ?? row.campaign_id,
        orders: Number(row.orders),
        revenue,
        revenue_per_recipient: sent > 0 ? round2(revenue / sent) : 0,
        sent,
        sent_at: row.sent_at ? iso(row.sent_at) : null,
        status: row.status,
      };
    }),
    by_flow: byFlow.map((row) => ({
      flow_id: row.flow_id,
      name: row.name ?? row.flow_id,
      orders: Number(row.orders),
      revenue: round2(Number(row.revenue ?? 0)),
      status: row.status,
    })),
    by_flow_step: byStep.map((row) => ({
      flow_id: row.flow_id,
      flow_name: row.flow_name ?? row.flow_id,
      orders: Number(row.orders),
      revenue: round2(Number(row.revenue ?? 0)),
      step_key: row.step_key,
      template_id: row.template_id,
      template_name: row.template_name,
    })),
    currency,
    daily: daily.map((row) => ({
      attributed_revenue: round2(Number(row.attributed_revenue ?? 0)),
      date: row.date,
      store_revenue: round2(Number(row.store_revenue ?? 0)),
    })),
    last_computed_at: attrTotals?.last_computed_at
      ? iso(attrTotals.last_computed_at)
      : null,
    model: ATTRIBUTION_MODEL,
    range: { from, to },
    recent_orders: recent.map((row) => {
      const orderAt = new Date(String(row.order_at)).getTime();
      const touchedAtValue = row.clicked_at ?? row.email_sent_at;
      const clickedAt = new Date(String(touchedAtValue)).getTime();
      const isCampaign = Boolean(row.campaign_id);
      return {
        attribution:
          row.model === DISCOUNT_CODE_MODEL
            ? ("discount_code" as const)
            : ("click" as const),
        campaign_id: row.campaign_id,
        click_url: row.click_url,
        clicked_at: iso(touchedAtValue),
        customer_email: row.customer_email,
        discount_code: row.discount_code,
        flow_id: row.flow_id,
        flow_step_key: row.flow_step_key,
        hours_to_purchase:
          Math.round(((orderAt - clickedAt) / 3_600_000) * 10) / 10,
        order_at: iso(row.order_at),
        order_id: row.order_id,
        order_name: row.order_name,
        revenue: round2(Number(row.revenue ?? 0)),
        source_name: isCampaign
          ? (row.campaign_name ?? String(row.campaign_id))
          : (row.flow_name ?? String(row.flow_id)),
        source_type: isCampaign ? "campaign" : "flow",
        template_name: row.template_name,
      };
    }),
    timezone: REPORT_TZ,
    totals: {
      attributed_orders: Number(attrTotals?.orders ?? 0),
      attributed_revenue: round2(attributedRevenue),
      campaign_revenue: round2(Number(attrTotals?.campaign_revenue ?? 0)),
      click_orders:
        Number(attrTotals?.orders ?? 0) - Number(attrTotals?.code_orders ?? 0),
      click_revenue: round2(
        attributedRevenue - Number(attrTotals?.code_revenue ?? 0),
      ),
      code_orders: Number(attrTotals?.code_orders ?? 0),
      code_revenue: round2(Number(attrTotals?.code_revenue ?? 0)),
      flow_revenue: round2(Number(attrTotals?.flow_revenue ?? 0)),
      share_of_store_revenue:
        storeRevenue > 0
          ? Math.round((attributedRevenue / storeRevenue) * 1000) / 10
          : 0,
      store_orders: Number(storeTotals?.orders ?? 0),
      store_revenue: round2(storeRevenue),
    },
    window_days: ATTRIBUTION_WINDOW_DAYS,
  };
}

/** Attributed orders/revenue per campaign or flow (for list pages). */
export async function attributionTotalsBySource(input: {
  from: Date;
  storeId: string;
  to: Date;
}) {
  const result = rows<{
    campaign_id: string | null;
    flow_id: string | null;
    orders: number;
    revenue: number;
  }>(
    await getDb().execute(sql`
      select
        campaign_id,
        case when campaign_id is null then flow_id end as flow_id,
        count(*)::int as orders,
        sum(revenue)::float as revenue
      from email_attribution
      where store_id = ${input.storeId}
        and order_created_at >= ${input.from.toISOString()}
        and order_created_at < ${input.to.toISOString()}
      group by 1, 2
    `),
  );
  return {
    attributed_orders: result.reduce((sum, row) => sum + Number(row.orders), 0),
    attributed_revenue: round2(
      result.reduce((sum, row) => sum + Number(row.revenue), 0),
    ),
    by_campaign: result
      .filter((row) => row.campaign_id)
      .map((row) => ({
        campaign_id: String(row.campaign_id),
        orders: Number(row.orders),
        revenue: round2(Number(row.revenue)),
      })),
    by_flow: result
      .filter((row) => row.flow_id)
      .map((row) => ({
        flow_id: String(row.flow_id),
        orders: Number(row.orders),
        revenue: round2(Number(row.revenue)),
      })),
  };
}
