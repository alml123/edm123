"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Mail,
  MousePointerClick,
  Users,
  Wallet,
} from "lucide-react";

import { adminFetch } from "../../admin-api";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { MetricCard } from "../../components/admin/metric-card";
import { PageHeader } from "../../components/admin/page-header";
import { useOptionalStoreScope } from "../../store-scope";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import { cn } from "../../../../lib/utils";
import { useDocumentLocale, type UiLocale } from "../../use-document-locale";

type HealthStatus = "ok" | "warning" | "critical" | "paused";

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
    status: HealthStatus;
  };
  error: string | null;
}

export interface StoresOverview {
  generated_at: string;
  range: { from: string; to: string; days: number };
  stores: StoreOverviewRow[];
  totals_by_currency: {
    currency: string;
    stores: number;
    attributed_revenue: number;
    store_revenue: number;
    attributed_orders: number;
  }[];
  totals: {
    stores: number;
    active_subscribers: number;
    sent: number;
    clicked: number;
  };
}

const RANGES = [7, 30, 90] as const;

const copy = {
  zh: {
    title: "全部店铺",
    description:
      "一屏看清每个品牌的表现。每个数字都只在该店铺内计算，绝不跨店混算；不同币种分开汇总。",
    days: (d: number) => `近 ${d} 天`,
    loading: "正在汇总各店铺数据",
    none: "还没有店铺。",
    emailRevenue: "邮件带来的收入",
    emailRevenueDetail: (n: number) => `${n} 笔归因订单 · 按币种分开`,
    activeSubs: "可营销订阅者",
    sent: "发送量",
    clicks: "真人点击",
    clickDetail: (rate: string) => `整体点击率 ${rate}`,
    open: "进入此店铺",
    revenue: "邮件收入",
    share: (pct: number) => `占店铺销售额 ${pct}%`,
    openRate: "打开率",
    clickRate: "点击率",
    subscribers: "订阅者",
    netNew: (n: number) => `${n >= 0 ? "+" : ""}${n.toLocaleString()} 净增`,
    flows: "运行中流程",
    campaigns: "已发活动",
    lastCampaign: "最近活动",
    never: "暂无",
    rpe: "每封收入",
    bounce: "退信率",
    complaint: "投诉率",
    compare: "店铺对比",
    compareHint: "同一时间范围内的横向对比；绿色为该项最佳。",
    store: "店铺",
    health: {
      ok: "正常",
      warning: "需关注",
      critical: "异常",
      paused: "已暂停",
    } as Record<HealthStatus, string>,
    sent24: (n: number, cap: number) =>
      `24 小时已发 ${n.toLocaleString()} / 上限 ${cap.toLocaleString()}`,
    noDelivery: "未开启发信",
    noShopify: "Shopify 未连接",
    loadError: "此店铺数据加载失败",
    currencyNote: "不同币种不做换算",
  },
  en: {
    title: "All stores",
    description:
      "Every brand at a glance. Each number is computed inside its own store only, never mixed across stores; currencies are totalled separately.",
    days: (d: number) => `Last ${d} days`,
    loading: "Collecting every store's numbers",
    none: "No stores yet.",
    emailRevenue: "Email revenue",
    emailRevenueDetail: (n: number) => `${n} attributed orders · per currency`,
    activeSubs: "Marketable subscribers",
    sent: "Emails sent",
    clicks: "Human clicks",
    clickDetail: (rate: string) => `Overall click rate ${rate}`,
    open: "Open this store",
    revenue: "Email revenue",
    share: (pct: number) => `${pct}% of store sales`,
    openRate: "Open rate",
    clickRate: "Click rate",
    subscribers: "Subscribers",
    netNew: (n: number) => `${n >= 0 ? "+" : ""}${n.toLocaleString()} net`,
    flows: "Live flows",
    campaigns: "Campaigns sent",
    lastCampaign: "Last campaign",
    never: "None yet",
    rpe: "Revenue / email",
    bounce: "Bounce rate",
    complaint: "Complaint rate",
    compare: "Compare stores",
    compareHint: "Side by side for the same range; green marks the best value.",
    store: "Store",
    health: {
      ok: "Healthy",
      warning: "Watch",
      critical: "Problem",
      paused: "Paused",
    } as Record<HealthStatus, string>,
    sent24: (n: number, cap: number) =>
      `${n.toLocaleString()} sent in 24h / cap ${cap.toLocaleString()}`,
    noDelivery: "Sending off",
    noShopify: "Shopify not connected",
    loadError: "Couldn't load this store",
    currencyNote: "Currencies are never converted",
  },
} as const;

function formatMoney(value: number, currency: string, locale: UiLocale) {
  if (!currency) return "—";
  try {
    return new Intl.NumberFormat(locale === "zh" ? "zh-NZ" : "en-NZ", {
      currency,
      maximumFractionDigits: value >= 1000 ? 0 : 2,
      style: "currency",
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function formatDate(value: string, locale: UiLocale) {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-NZ", {
    day: "numeric",
    month: "short",
    timeZone: "Pacific/Auckland",
  }).format(new Date(value));
}

const pct = (value: number) => `${value.toFixed(1)}%`;

const healthTone: Record<HealthStatus, string> = {
  ok: "bg-emerald-500",
  warning: "bg-amber-500",
  critical: "bg-red-500",
  paused: "bg-zinc-400",
};

export function useStoresOverview(days: number) {
  return useQuery({
    queryFn: () =>
      adminFetch<{ overview: StoresOverview }>(
        `stores-overview?days=${days}`,
      ).then((data) => data.overview),
    queryKey: ["messaging", "stores-overview", days],
    refetchInterval: 120_000,
  });
}

function StoreMark({ row }: { row: StoreOverviewRow }) {
  if (row.store.logo_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt={row.store.name}
        className="h-7 max-w-[120px] object-contain"
        src={row.store.logo_url}
      />
    );
  }
  return (
    <span className="flex size-7 items-center justify-center rounded-full border text-xs font-semibold tracking-wide">
      {row.store.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="grid gap-0.5">
      <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="text-base font-semibold tabular-nums">{value}</span>
      {detail ? (
        <span className="text-xs text-muted-foreground">{detail}</span>
      ) : null}
    </div>
  );
}

export default function StoresOverviewPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const router = useRouter();
  const scope = useOptionalStoreScope();
  const [days, setDays] = useState<number>(30);
  const query = useStoresOverview(days);
  const data = query.data;

  const openStore = (id: string) => {
    scope?.setStoreId(id);
    router.push("/messaging");
  };

  const header = (
    <PageHeader
      actions={
        <div className="flex rounded-md border p-0.5">
          {RANGES.map((value) => (
            <button
              className={cn(
                "rounded px-3 py-1 text-sm transition-colors",
                value === days
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              key={value}
              onClick={() => setDays(value)}
              type="button"
            >
              {t.days(value)}
            </button>
          ))}
        </div>
      }
      description={t.description}
      title={t.title}
    />
  );

  if (query.isError) {
    return (
      <div className="grid gap-6">
        {header}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="grid gap-6">
        {header}
        <LoadingState label={t.loading} />
      </div>
    );
  }
  if (!data.stores.length) {
    return (
      <div className="grid gap-6">
        {header}
        <EmptyState message={t.none} />
      </div>
    );
  }

  const stores = data.stores;
  const totalOrders = data.totals_by_currency.reduce(
    (sum, row) => sum + row.attributed_orders,
    0,
  );
  const revenueLine = data.totals_by_currency.length
    ? data.totals_by_currency
        .map((row) => formatMoney(row.attributed_revenue, row.currency, locale))
        .join(" · ")
    : "—";
  const overallClickRate = data.totals.sent
    ? pct(Math.round((data.totals.clicked / data.totals.sent) * 1000) / 10)
    : "—";

  // Comparison table: best value per metric (higher is better unless noted).
  const metrics: {
    key: string;
    label: string;
    value: (row: StoreOverviewRow) => number;
    format: (row: StoreOverviewRow) => string;
    lowerIsBetter?: boolean;
    comparable?: boolean;
  }[] = [
    {
      key: "revenue",
      label: t.revenue,
      value: (row) => row.revenue.attributed_revenue,
      format: (row) =>
        formatMoney(
          row.revenue.attributed_revenue,
          row.revenue.currency,
          locale,
        ),
      comparable: false,
    },
    {
      key: "share",
      label: locale === "zh" ? "收入占比" : "Share of sales",
      value: (row) => row.revenue.share_of_store_revenue,
      format: (row) => pct(row.revenue.share_of_store_revenue),
    },
    {
      key: "rpe",
      label: t.rpe,
      value: (row) => row.revenue.revenue_per_email,
      format: (row) =>
        formatMoney(
          row.revenue.revenue_per_email,
          row.revenue.currency,
          locale,
        ),
      comparable: false,
    },
    {
      key: "sent",
      label: t.sent,
      value: (row) => row.email.sent,
      format: (row) => row.email.sent.toLocaleString(),
      comparable: false,
    },
    {
      key: "open",
      label: t.openRate,
      value: (row) => row.email.open_rate,
      format: (row) => pct(row.email.open_rate),
    },
    {
      key: "click",
      label: t.clickRate,
      value: (row) => row.email.click_rate,
      format: (row) => pct(row.email.click_rate),
    },
    {
      key: "bounce",
      label: t.bounce,
      value: (row) => row.email.bounce_rate,
      format: (row) => pct(row.email.bounce_rate),
      lowerIsBetter: true,
    },
    {
      key: "complaint",
      label: t.complaint,
      value: (row) => row.email.complaint_rate,
      format: (row) => `${row.email.complaint_rate.toFixed(2)}%`,
      lowerIsBetter: true,
    },
    {
      key: "subs",
      label: t.subscribers,
      value: (row) => row.audience.active_subscribers,
      format: (row) => row.audience.active_subscribers.toLocaleString(),
      comparable: false,
    },
    {
      key: "net",
      label: locale === "zh" ? "订阅净增" : "Net new subscribers",
      value: (row) => row.audience.net,
      format: (row) =>
        `${row.audience.net >= 0 ? "+" : ""}${row.audience.net.toLocaleString()}`,
      comparable: false,
    },
  ];
  const best = (metric: (typeof metrics)[number]) => {
    if (metric.comparable === false || stores.length < 2) return null;
    const live = stores.filter((row) => !row.error && row.email.sent > 0);
    if (live.length < 2) return null;
    const values = live.map(metric.value);
    const target = metric.lowerIsBetter
      ? Math.min(...values)
      : Math.max(...values);
    return live.filter((row) => metric.value(row) === target).length ===
      live.length
      ? null
      : target;
  };

  return (
    <div className="grid gap-6">
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          detail={t.emailRevenueDetail(totalOrders)}
          icon={<Wallet className="size-4 text-muted-foreground" />}
          label={t.emailRevenue}
          value={revenueLine}
        />
        <MetricCard
          detail={`${data.totals.stores} ${locale === "zh" ? "个店铺" : "stores"}`}
          icon={<Users className="size-4 text-muted-foreground" />}
          label={t.activeSubs}
          value={data.totals.active_subscribers.toLocaleString()}
        />
        <MetricCard
          icon={<Mail className="size-4 text-muted-foreground" />}
          label={t.sent}
          value={data.totals.sent.toLocaleString()}
        />
        <MetricCard
          detail={t.clickDetail(overallClickRate)}
          icon={<MousePointerClick className="size-4 text-muted-foreground" />}
          label={t.clicks}
          value={data.totals.clicked.toLocaleString()}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {stores.map((row) => (
          <Card
            className="overflow-hidden rounded-lg"
            key={row.store.id}
            style={
              row.store.brand_color
                ? { borderTop: `3px solid ${row.store.brand_color}` }
                : undefined
            }
          >
            <CardHeader className="flex-row items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <StoreMark row={row} />
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">
                    {row.store.name}
                  </CardTitle>
                  <p className="truncate text-xs text-muted-foreground">
                    {row.store.shop_domain ?? "—"}
                  </p>
                </div>
              </div>
              <Badge className="shrink-0 gap-1.5" variant="outline">
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 rounded-full",
                    healthTone[row.health.status],
                  )}
                />
                {t.health[row.health.status]}
              </Badge>
            </CardHeader>
            <CardContent className="grid gap-5">
              {row.error ? (
                <p className="text-sm text-destructive">
                  {t.loadError}: {row.error}
                </p>
              ) : null}
              <div>
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  {t.revenue}
                </span>
                <div className="text-2xl font-semibold tabular-nums">
                  {formatMoney(
                    row.revenue.attributed_revenue,
                    row.revenue.currency,
                    locale,
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {t.share(row.revenue.share_of_store_revenue)} ·{" "}
                  {row.revenue.attributed_orders}{" "}
                  {locale === "zh" ? "笔订单" : "orders"}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <Stat label={t.sent} value={row.email.sent.toLocaleString()} />
                <Stat label={t.openRate} value={pct(row.email.open_rate)} />
                <Stat label={t.clickRate} value={pct(row.email.click_rate)} />
                <Stat
                  detail={t.netNew(row.audience.net)}
                  label={t.subscribers}
                  value={row.audience.active_subscribers.toLocaleString()}
                />
                <Stat
                  label={t.flows}
                  value={row.activity.active_flows.toLocaleString()}
                />
                <Stat
                  detail={
                    row.activity.last_campaign_sent_at
                      ? `${t.lastCampaign} ${formatDate(row.activity.last_campaign_sent_at, locale)}`
                      : `${t.lastCampaign} ${t.never}`
                  }
                  label={t.campaigns}
                  value={row.activity.campaigns_sent.toLocaleString()}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>
                    {t.sent24(row.health.sent_24h, row.health.daily_cap)}
                  </span>
                  {!row.store.delivery_enabled ? (
                    <Badge variant="secondary">{t.noDelivery}</Badge>
                  ) : null}
                  {!row.store.shopify_connected ? (
                    <Badge variant="secondary">{t.noShopify}</Badge>
                  ) : null}
                </div>
                <Button
                  onClick={() => openStore(row.store.id)}
                  size="sm"
                  variant={
                    scope?.storeId === row.store.id ? "default" : "outline"
                  }
                >
                  {t.open}
                  <ArrowRight className="size-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {stores.length > 1 ? (
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle className="text-base">{t.compare}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {t.compareHint} {t.currencyNote}.
            </p>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.store}</TableHead>
                  {metrics.map((metric) => (
                    <TableHead className="text-right" key={metric.key}>
                      {metric.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {stores.map((row) => (
                  <TableRow key={row.store.id}>
                    <TableCell className="font-medium">
                      {row.store.name}
                    </TableCell>
                    {metrics.map((metric) => {
                      const target = best(metric);
                      const isBest =
                        target !== null &&
                        !row.error &&
                        row.email.sent > 0 &&
                        metric.value(row) === target;
                      return (
                        <TableCell
                          className={cn(
                            "text-right tabular-nums",
                            isBest &&
                              "font-semibold text-emerald-600 dark:text-emerald-400",
                          )}
                          key={metric.key}
                        >
                          {metric.format(row)}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
