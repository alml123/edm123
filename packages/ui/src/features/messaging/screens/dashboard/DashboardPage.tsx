"use client";

import {
  Activity,
  Ban,
  CheckCircle2,
  DollarSign,
  Eye,
  Info,
  Mail,
  MousePointerClick,
  Percent,
  ShoppingBag,
  ShieldAlert,
  Target,
  TrendingUp,
  UserMinus,
  Users,
  Workflow,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../../../../components/ui/tabs";
import { cn } from "../../../../lib/utils";
import type {
  DeliverabilityAnalytics,
  DeliverabilityCounts,
  EmailEvent,
} from "../../admin-types";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { MetricCard } from "../../components/admin/metric-card";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import {
  useDashboardStats,
  useDeliverabilityAnalytics,
  useEmailCampaigns,
  useEmailEvents,
  useEmailFlows,
  useSalesAnalytics,
} from "../../use-admin";
import {
  useDocumentLocale,
  type UiLocale,
} from "../../use-document-locale";

const rangeOptions = [7, 30, 90] as const;
const emptyCounts: DeliverabilityCounts = {
  bounced: 0,
  clicked: 0,
  complained: 0,
  delivered: 0,
  opened: 0,
  sent: 0,
  unsubscribed: 0,
};

const copy = {
  zh: {
    title: "分析中心",
    description:
      "对齐 Klaviyo / Mailchimp 的报告视图：收入归因、互动表现与送达健康度。",
    rangeAria: "分析日期范围",
    tabOverview: "概览",
    tabRevenue: "收入与归因",
    tabEngagement: "互动表现",
    tabDeliverability: "送达健康",
    heroAttributed: "归因收入",
    heroStore: "店铺销售额",
    heroOpen: "打开率",
    heroClick: "点击率",
    ofStoreRevenue: "占店铺销售额",
    ofSent: "占已发送",
    ofDelivered: "占已送达",
    attributionModel: "归因模型",
    attributionModelDetail: (days: number) =>
      `近 ${days} 天窗口 · 优先最近点击，否则最近打开（last-touch）`,
    conversionStrip: "转化与受众",
    attributedOrders: "归因订单",
    attributedShare: "归因占比",
    revenuePerRecipient: "每收件人收入",
    aov: "客单价",
    sent: "已发送",
    delivered: "已送达",
    opened: "已打开",
    clicked: "已点击",
    bounced: "退回",
    complained: "投诉",
    unsubscribed: "退订",
    deliveryRate: "送达率",
    bounceRate: "退回率",
    complaintRate: "投诉率",
    unsubscribeRate: "退订率",
    engagementTrend: "互动趋势",
    volumeTrend: "发送量趋势",
    rateTrend: "打开 / 点击率趋势",
    rangeHint: (from: string, to: string) => `${from}–${to} · UTC`,
    lastDays: (days: number) => `近 ${days} 天 · UTC`,
    trendFootnote:
      "计数按事件类型去重。打开与点击仅供参考，部分客户端会拦截或预取追踪像素。",
    loadingTrend: "加载趋势",
    noActivity: (days: number) => `近 ${days} 天没有邮件活动。`,
    channelSplit: "渠道归因拆分",
    campaigns: "Campaign",
    flows: "Flow",
    channelHint: "按最近触达归因到 Campaign 或 Flow。",
    performanceByCampaign: "Campaign 归因表现",
    performanceByFlow: "Flow 归因表现",
    name: "名称",
    revenue: "收入",
    orders: "订单",
    share: "占比",
    noCampaignAttr: "该区间暂无 Campaign 归因订单。",
    noFlowAttr: "该区间暂无 Flow 归因订单。",
    salesTitle: "店铺销售",
    salesHint: "来自已同步的 Shopify 订单。",
    buyers: "下单客户",
    lifetimeBuyers: "有消费客户",
    avgSpent: "平均累计消费",
    maxSpent: "最高累计消费",
    topCustomers: "区间消费 Top 客户",
    noCustomers: "该区间暂无带邮箱的订单。",
    audienceTitle: "受众快照",
    audienceGrowth: "受众增长",
    subscribedSeries: "新订阅",
    unsubscribedSeries: "退订",
    netSeries: "净增",
    profiles: "资料库",
    activeSubscribers: "有效订阅者",
    activeFlows: "自动化",
    activeSuppressions: "有效抑制",
    recordedEvents: "已记录事件",
    recentEvents: "最近送达事件",
    loadingRecent: "加载最近送达",
    recentCaption: "最近记录的邮件送达事件",
    event: "事件",
    recipient: "收件人",
    when: "时间",
    noRecent: "暂无最近送达事件。",
    domainHealth: "收件域名健康度",
    providerHealth: "发信服务商健康度",
    domainHint: "按发送量排序的主要收件域名。",
    providerHint: "退订属于同意管理动作，不会归因到发信服务商。",
    loadingBreakdown: (kind: string) => `加载${kind}明细`,
    domain: "域名",
    provider: "服务商",
    complaints: "投诉",
    noKindActivity: (kind: string) => `本周期暂无${kind}活动。`,
    domainWord: "域名",
    providerWord: "服务商",
    calculating: "计算中…",
    unknown: "未知",
    unnamed: "未命名",
    openRateSeries: "打开率 %",
    clickRateSeries: "点击率 %",
  },
  en: {
    title: "Analytics",
    description:
      "Klaviyo / Mailchimp-style reporting: revenue attribution, engagement, and deliverability.",
    rangeAria: "Analytics date range",
    tabOverview: "Overview",
    tabRevenue: "Revenue",
    tabEngagement: "Engagement",
    tabDeliverability: "Deliverability",
    heroAttributed: "Attributed revenue",
    heroStore: "Store revenue",
    heroOpen: "Open rate",
    heroClick: "Click rate",
    ofStoreRevenue: "of store revenue",
    ofSent: "of sent",
    ofDelivered: "of delivered",
    attributionModel: "Attribution model",
    attributionModelDetail: (days: number) =>
      `${days}-day window · last click, else last open (last-touch)`,
    conversionStrip: "Conversion & audience",
    attributedOrders: "Attributed orders",
    attributedShare: "Attribution share",
    revenuePerRecipient: "Revenue / recipient",
    aov: "AOV",
    sent: "Sent",
    delivered: "Delivered",
    opened: "Opened",
    clicked: "Clicked",
    bounced: "Bounced",
    complained: "Complained",
    unsubscribed: "Unsubscribed",
    deliveryRate: "Delivery rate",
    bounceRate: "Bounce rate",
    complaintRate: "Complaint rate",
    unsubscribeRate: "Unsubscribe rate",
    engagementTrend: "Engagement trend",
    volumeTrend: "Send volume",
    rateTrend: "Open / click rates",
    rangeHint: (from: string, to: string) => `${from}–${to} · UTC`,
    lastDays: (days: number) => `Last ${days} days · UTC`,
    trendFootnote:
      "Counts are unique by event type. Opens and clicks are directional because clients may block or prefetch tracking pixels.",
    loadingTrend: "Loading trend",
    noActivity: (days: number) =>
      `No email activity in the last ${days} days.`,
    channelSplit: "Channel attribution",
    campaigns: "Campaigns",
    flows: "Flows",
    channelHint: "Last-touch attribution to campaigns or flows.",
    performanceByCampaign: "Campaign performance",
    performanceByFlow: "Flow performance",
    name: "Name",
    revenue: "Revenue",
    orders: "Orders",
    share: "Share",
    noCampaignAttr: "No campaign-attributed orders in this range.",
    noFlowAttr: "No flow-attributed orders in this range.",
    salesTitle: "Store sales",
    salesHint: "From synced Shopify orders.",
    buyers: "Buyers",
    lifetimeBuyers: "Buyers with spend",
    avgSpent: "Avg lifetime spend",
    maxSpent: "Max lifetime spend",
    topCustomers: "Top customers in range",
    noCustomers: "No emailed orders in this range yet.",
    audienceTitle: "Audience snapshot",
    audienceGrowth: "Audience growth",
    subscribedSeries: "Subscribed",
    unsubscribedSeries: "Unsubscribed",
    netSeries: "Net",
    profiles: "Profiles",
    activeSubscribers: "Active subscribers",
    activeFlows: "Flows",
    activeSuppressions: "Active suppressions",
    recordedEvents: "Recorded events",
    recentEvents: "Recent delivery events",
    loadingRecent: "Loading recent deliveries",
    recentCaption: "Most recently recorded email delivery events",
    event: "Event",
    recipient: "Recipient",
    when: "When",
    noRecent: "No recent delivery events.",
    domainHealth: "Recipient domain health",
    providerHealth: "Delivery provider health",
    domainHint: "Top recipient domains ordered by sent volume.",
    providerHint:
      "Unsubscribes are consent actions and are not attributed to a delivery provider.",
    loadingBreakdown: (kind: string) => `Loading ${kind} breakdown`,
    domain: "Domain",
    provider: "Provider",
    complaints: "Complaints",
    noKindActivity: (kind: string) => `No ${kind} activity in this period.`,
    domainWord: "domain",
    providerWord: "provider",
    calculating: "Calculating…",
    unknown: "unknown",
    unnamed: "Untitled",
    openRateSeries: "Open rate %",
    clickRateSeries: "Click rate %",
  },
} as const;

type DashCopy = (typeof copy)[UiLocale];

export default function DashboardPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const [rangeDays, setRangeDays] = useState<(typeof rangeOptions)[number]>(30);
  const analytics = useDeliverabilityAnalytics(rangeDays);
  const sales = useSalesAnalytics(rangeDays);
  const stats = useDashboardStats();
  const events = useEmailEvents();
  const campaigns = useEmailCampaigns();
  const flows = useEmailFlows();

  const totals = analytics.data?.totals;
  const salesTotals = sales.data?.totals;
  const attribution = sales.data?.attribution;
  const currency = sales.data?.currency ?? "NZD";
  const chartData = buildDailyTrend(analytics.data, rangeDays, locale);
  const audienceChartData = buildAudienceTrend(
    analytics.data,
    rangeDays,
    locale,
  );
  const recentEvents = (events.data ?? []).slice(0, 10);
  const loadError =
    analytics.error ?? sales.error ?? stats.error ?? events.error;

  const campaignNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of campaigns.data ?? []) map.set(row.id, row.name);
    return map;
  }, [campaigns.data]);

  const flowNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of flows.data ?? []) map.set(row.id, row.name);
    return map;
  }, [flows.data]);

  const storeRevenue = Number(salesTotals?.revenue ?? 0);
  const attributedRevenue = Number(attribution?.attributed_revenue ?? 0);
  const attributedOrders = Number(attribution?.attributed_orders ?? 0);
  const attributionShare =
    storeRevenue > 0 ? (attributedRevenue / storeRevenue) * 100 : 0;
  const revenuePerRecipient =
    (totals?.sent ?? 0) > 0 ? attributedRevenue / (totals?.sent ?? 1) : 0;
  const windowDays = attribution?.window_days ?? 5;

  const campaignRows = [...(attribution?.by_campaign ?? [])].sort(
    (a, b) => b.revenue - a.revenue,
  );
  const flowRows = [...(attribution?.by_flow ?? [])].sort(
    (a, b) => b.revenue - a.revenue,
  );
  const campaignRevenue = campaignRows.reduce((sum, row) => sum + row.revenue, 0);
  const flowRevenue = flowRows.reduce((sum, row) => sum + row.revenue, 0);
  const channelTotal = campaignRevenue + flowRevenue;

  const hasVolume =
    Boolean(totals?.sent) ||
    Boolean(totals?.unsubscribed) ||
    Boolean(totals?.bounced) ||
    Boolean(totals?.complained);

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <div
            aria-label={t.rangeAria}
            className="flex items-center rounded-md border p-1"
            role="group"
          >
            {rangeOptions.map((days) => (
              <Button
                aria-pressed={rangeDays === days}
                key={days}
                onClick={() => setRangeDays(days)}
                size="sm"
                variant={rangeDays === days ? "secondary" : "ghost"}
              >
                {days}d
              </Button>
            ))}
          </div>
        }
      />

      {loadError ? (
        <ErrorState
          error={loadError}
          onRetry={() => {
            void Promise.all([
              analytics.refetch(),
              sales.refetch(),
              stats.refetch(),
              events.refetch(),
              campaigns.refetch(),
              flows.refetch(),
            ]);
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="rounded-md px-2.5 py-1 font-normal">
          <Target className="size-3.5" />
          {t.attributionModel}
        </Badge>
        <p className="text-xs text-muted-foreground">
          {t.attributionModelDetail(windowDays)}
        </p>
      </div>

      <Tabs defaultValue="overview" className="gap-5">
        <TabsList variant="line" className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="overview">{t.tabOverview}</TabsTrigger>
          <TabsTrigger value="revenue">{t.tabRevenue}</TabsTrigger>
          <TabsTrigger value="engagement">{t.tabEngagement}</TabsTrigger>
          <TabsTrigger value="deliverability">{t.tabDeliverability}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid gap-5">
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <HeroMetric
              detail={
                sales.isPending
                  ? t.calculating
                  : `${formatRate(attributionShare)} ${t.ofStoreRevenue}`
              }
              icon={<DollarSign className="size-4" />}
              label={t.heroAttributed}
              tone="accent"
              value={
                sales.isPending
                  ? "…"
                  : formatMoney(attributedRevenue, currency, locale)
              }
            />
            <HeroMetric
              detail={t.salesHint}
              icon={<ShoppingBag className="size-4" />}
              label={t.heroStore}
              value={
                sales.isPending
                  ? "…"
                  : formatMoney(storeRevenue, currency, locale)
              }
            />
            <HeroMetric
              detail={rateDetail(analytics.isPending, totals?.open_rate, t)}
              icon={<Eye className="size-4" />}
              label={t.heroOpen}
              value={
                analytics.isPending
                  ? "…"
                  : formatRate(totals?.open_rate ?? 0)
              }
            />
            <HeroMetric
              detail={rateDetail(analytics.isPending, totals?.click_rate, t)}
              icon={<MousePointerClick className="size-4" />}
              label={t.heroClick}
              value={
                analytics.isPending
                  ? "…"
                  : formatRate(totals?.click_rate ?? 0)
              }
            />
          </section>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <MetricCard
              icon={<Mail className="size-4 text-muted-foreground" />}
              label={t.sent}
              value={metricValue(analytics.isPending, totals?.sent)}
            />
            <MetricCard
              detail={rateDetail(
                analytics.isPending,
                totals?.delivery_rate,
                t,
              )}
              icon={<CheckCircle2 className="size-4 text-emerald-600" />}
              label={t.delivered}
              value={metricValue(analytics.isPending, totals?.delivered)}
            />
            <MetricCard
              icon={<Target className="size-4 text-indigo-600" />}
              label={t.attributedOrders}
              value={metricValue(sales.isPending, attributedOrders)}
            />
            <MetricCard
              icon={<Percent className="size-4 text-muted-foreground" />}
              label={t.attributedShare}
              value={
                sales.isPending ? "…" : formatRate(attributionShare)
              }
            />
            <MetricCard
              icon={<TrendingUp className="size-4 text-emerald-600" />}
              label={t.revenuePerRecipient}
              value={
                sales.isPending || analytics.isPending
                  ? "…"
                  : formatMoney(revenuePerRecipient, currency, locale)
              }
            />
            <MetricCard
              icon={<ShoppingBag className="size-4 text-muted-foreground" />}
              label={t.aov}
              value={
                sales.isPending
                  ? "…"
                  : formatMoney(Number(salesTotals?.aov ?? 0), currency, locale)
              }
            />
          </section>

          <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
            <Card className="rounded-lg">
              <CardHeader className="gap-1">
                <CardTitle>{t.engagementTrend}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {analytics.data
                    ? t.rangeHint(
                        formatUtcDate(analytics.data.range.from, locale),
                        formatUtcDate(analytics.data.range.to, locale),
                      )
                    : t.lastDays(rangeDays)}
                  {" · "}
                  {t.trendFootnote}
                </p>
              </CardHeader>
              <CardContent>
                {analytics.isPending ? (
                  <LoadingState label={t.loadingTrend} />
                ) : hasVolume ? (
                  <div className="h-80">
                    <ResponsiveContainer height="100%" width="100%">
                      <AreaChart
                        data={chartData}
                        margin={{ bottom: 4, left: 0, right: 12, top: 8 }}
                      >
                        <defs>
                          <linearGradient
                            id="sentFill"
                            x1="0"
                            x2="0"
                            y1="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="var(--chart-2)"
                              stopOpacity={0.28}
                            />
                            <stop
                              offset="100%"
                              stopColor="var(--chart-2)"
                              stopOpacity={0.02}
                            />
                          </linearGradient>
                          <linearGradient
                            id="openedFill"
                            x1="0"
                            x2="0"
                            y1="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="var(--chart-1)"
                              stopOpacity={0.24}
                            />
                            <stop
                              offset="100%"
                              stopColor="var(--chart-1)"
                              stopOpacity={0.02}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          axisLine={false}
                          dataKey="label"
                          interval="preserveStartEnd"
                          minTickGap={28}
                          tickLine={false}
                          tickMargin={8}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          width={36}
                        />
                        <Tooltip />
                        <Legend />
                        <Area
                          dataKey="sent"
                          fill="url(#sentFill)"
                          name={t.sent}
                          stroke="var(--chart-2)"
                          strokeWidth={2}
                          type="monotone"
                        />
                        <Area
                          dataKey="opened"
                          fill="url(#openedFill)"
                          name={t.opened}
                          stroke="var(--chart-1)"
                          strokeWidth={2}
                          type="monotone"
                        />
                        <Line
                          dataKey="clicked"
                          dot={false}
                          name={t.clicked}
                          stroke="var(--chart-3)"
                          strokeWidth={2}
                          type="monotone"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState message={t.noActivity(rangeDays)} />
                )}
              </CardContent>
            </Card>

            <Card className="rounded-lg">
              <CardHeader className="gap-1">
                <CardTitle>{t.channelSplit}</CardTitle>
                <p className="text-xs text-muted-foreground">{t.channelHint}</p>
              </CardHeader>
              <CardContent className="grid gap-4">
                {sales.isPending ? (
                  <LoadingState label={t.calculating} />
                ) : channelTotal <= 0 ? (
                  <EmptyState message={t.noCampaignAttr} />
                ) : (
                  <>
                    <ChannelBar
                      campaign={campaignRevenue}
                      flow={flowRevenue}
                      labels={{
                        campaigns: t.campaigns,
                        flows: t.flows,
                      }}
                    />
                    <div className="grid gap-3">
                      <ChannelStat
                        label={t.campaigns}
                        revenue={formatMoney(
                          campaignRevenue,
                          currency,
                          locale,
                        )}
                        share={
                          channelTotal > 0
                            ? (campaignRevenue / channelTotal) * 100
                            : 0
                        }
                      />
                      <ChannelStat
                        label={t.flows}
                        revenue={formatMoney(flowRevenue, currency, locale)}
                        share={
                          channelTotal > 0
                            ? (flowRevenue / channelTotal) * 100
                            : 0
                        }
                      />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <section className="grid gap-3">
            <div>
              <h2 className="text-sm font-semibold">{t.audienceTitle}</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricCard
                icon={<Users className="size-4 text-muted-foreground" />}
                label={t.profiles}
                value={stats.data?.subscribers ?? "…"}
              />
              <MetricCard
                icon={<Users className="size-4 text-muted-foreground" />}
                label={t.activeSubscribers}
                value={
                  stats.isPending
                    ? "…"
                    : (stats.data?.active_subscribers ?? 0)
                }
              />
              <MetricCard
                icon={<Workflow className="size-4 text-muted-foreground" />}
                label={t.activeFlows}
                value={stats.data?.flows ?? "…"}
              />
              <MetricCard
                icon={<Ban className="size-4 text-muted-foreground" />}
                label={t.activeSuppressions}
                value={stats.data?.active_suppressions ?? "…"}
              />
              <MetricCard
                icon={<Activity className="size-4 text-muted-foreground" />}
                label={t.recordedEvents}
                value={stats.data?.email_events ?? "…"}
              />
            </div>
            <Card className="rounded-lg">
              <CardHeader className="gap-1">
                <CardTitle>{t.audienceGrowth}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {analytics.data?.audience
                    ? `${t.subscribedSeries} ${analytics.data.audience.totals.subscribed.toLocaleString()} · ${t.unsubscribedSeries} ${analytics.data.audience.totals.unsubscribed.toLocaleString()} · ${t.netSeries} ${analytics.data.audience.totals.net.toLocaleString()}`
                    : t.lastDays(rangeDays)}
                </p>
              </CardHeader>
              <CardContent>
                {analytics.isPending ? (
                  <LoadingState label={t.loadingTrend} />
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer height="100%" width="100%">
                      <AreaChart
                        data={audienceChartData}
                        margin={{ bottom: 4, left: 0, right: 12, top: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          axisLine={false}
                          dataKey="label"
                          interval="preserveStartEnd"
                          minTickGap={28}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          width={36}
                        />
                        <Tooltip />
                        <Legend />
                        <Area
                          dataKey="subscribed"
                          fill="var(--chart-4)"
                          fillOpacity={0.2}
                          name={t.subscribedSeries}
                          stroke="var(--chart-4)"
                          strokeWidth={2}
                          type="monotone"
                        />
                        <Area
                          dataKey="unsubscribed"
                          fill="var(--destructive)"
                          fillOpacity={0.12}
                          name={t.unsubscribedSeries}
                          stroke="var(--destructive)"
                          strokeWidth={2}
                          type="monotone"
                        />
                        <Line
                          dataKey="net"
                          dot={false}
                          name={t.netSeries}
                          stroke="var(--chart-1)"
                          strokeWidth={2}
                          type="monotone"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>
        </TabsContent>

        <TabsContent value="revenue" className="grid gap-5">
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <HeroMetric
              icon={<DollarSign className="size-4" />}
              label={t.heroStore}
              tone="accent"
              value={
                sales.isPending
                  ? "…"
                  : formatMoney(storeRevenue, currency, locale)
              }
            />
            <HeroMetric
              detail={`${formatRate(attributionShare)} ${t.ofStoreRevenue}`}
              icon={<Target className="size-4" />}
              label={t.heroAttributed}
              value={
                sales.isPending
                  ? "…"
                  : formatMoney(attributedRevenue, currency, locale)
              }
            />
            <MetricCard
              icon={<ShoppingBag className="size-4 text-muted-foreground" />}
              label={t.orders}
              value={metricValue(sales.isPending, salesTotals?.orders)}
            />
            <MetricCard
              icon={<Users className="size-4 text-muted-foreground" />}
              label={t.buyers}
              value={metricValue(sales.isPending, salesTotals?.buyers)}
            />
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <AttributionTable
              currency={currency}
              empty={t.noCampaignAttr}
              loading={sales.isPending}
              locale={locale}
              names={campaignNames}
              rows={campaignRows.map((row) => ({
                id: row.campaign_id,
                orders: row.orders,
                revenue: row.revenue,
              }))}
              t={t}
              title={t.performanceByCampaign}
              totalRevenue={attributedRevenue}
            />
            <AttributionTable
              currency={currency}
              empty={t.noFlowAttr}
              loading={sales.isPending}
              locale={locale}
              names={flowNames}
              rows={flowRows.map((row) => ({
                id: row.flow_id,
                orders: row.orders,
                revenue: row.revenue,
              }))}
              t={t}
              title={t.performanceByFlow}
              totalRevenue={attributedRevenue}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <Card className="rounded-lg">
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {t.lifetimeBuyers}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <p className="text-3xl font-semibold tracking-tight">
                  {sales.isPending
                    ? "…"
                    : Number(
                        sales.data?.lifetime.buyers_with_spend ?? 0,
                      ).toLocaleString()}
                </p>
                <div className="grid gap-1 text-sm text-muted-foreground">
                  <p>
                    {t.avgSpent}:{" "}
                    {sales.isPending
                      ? "…"
                      : formatMoney(
                          Number(sales.data?.lifetime.avg_spent ?? 0),
                          currency,
                          locale,
                        )}
                  </p>
                  <p>
                    {t.maxSpent}:{" "}
                    {sales.isPending
                      ? "…"
                      : formatMoney(
                          Number(sales.data?.lifetime.max_spent ?? 0),
                          currency,
                          locale,
                        )}
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="rounded-lg">
              <CardHeader>
                <CardTitle>{t.topCustomers}</CardTitle>
              </CardHeader>
              <CardContent>
                {sales.isPending ? (
                  <LoadingState label="…" />
                ) : (sales.data?.top_customers.length ?? 0) === 0 ? (
                  <EmptyState message={t.noCustomers} />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Email</TableHead>
                        <TableHead className="text-right">
                          {t.revenue}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(sales.data?.top_customers ?? []).map((row) => (
                        <TableRow key={row.email}>
                          <TableCell className="font-medium">
                            {row.email}
                          </TableCell>
                          <TableCell className="text-right">
                            {formatMoney(row.spent, currency, locale)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="engagement" className="grid gap-5">
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <HeroMetric
              detail={rateDetail(analytics.isPending, totals?.open_rate, t)}
              icon={<Eye className="size-4" />}
              label={t.heroOpen}
              tone="accent"
              value={
                analytics.isPending
                  ? "…"
                  : formatRate(totals?.open_rate ?? 0)
              }
            />
            <HeroMetric
              detail={rateDetail(analytics.isPending, totals?.click_rate, t)}
              icon={<MousePointerClick className="size-4" />}
              label={t.heroClick}
              value={
                analytics.isPending
                  ? "…"
                  : formatRate(totals?.click_rate ?? 0)
              }
            />
            <MetricCard
              icon={<Mail className="size-4 text-muted-foreground" />}
              label={t.sent}
              value={metricValue(analytics.isPending, totals?.sent)}
            />
            <MetricCard
              icon={<Eye className="size-4 text-blue-600" />}
              label={t.opened}
              value={metricValue(analytics.isPending, totals?.opened)}
            />
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="rounded-lg">
              <CardHeader className="gap-1">
                <CardTitle>{t.volumeTrend}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {t.trendFootnote}
                </p>
              </CardHeader>
              <CardContent>
                {analytics.isPending ? (
                  <LoadingState label={t.loadingTrend} />
                ) : hasVolume ? (
                  <div className="h-72">
                    <ResponsiveContainer height="100%" width="100%">
                      <BarChart
                        data={chartData}
                        margin={{ bottom: 4, left: 0, right: 12, top: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          axisLine={false}
                          dataKey="label"
                          interval="preserveStartEnd"
                          minTickGap={28}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          width={36}
                        />
                        <Tooltip />
                        <Legend />
                        <Bar
                          dataKey="sent"
                          fill="var(--chart-2)"
                          name={t.sent}
                          radius={[3, 3, 0, 0]}
                        />
                        <Bar
                          dataKey="opened"
                          fill="var(--chart-1)"
                          name={t.opened}
                          radius={[3, 3, 0, 0]}
                        />
                        <Bar
                          dataKey="clicked"
                          fill="var(--chart-3)"
                          name={t.clicked}
                          radius={[3, 3, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState message={t.noActivity(rangeDays)} />
                )}
              </CardContent>
            </Card>

            <Card className="rounded-lg">
              <CardHeader className="gap-1">
                <CardTitle>{t.rateTrend}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {t.ofSent}
                </p>
              </CardHeader>
              <CardContent>
                {analytics.isPending ? (
                  <LoadingState label={t.loadingTrend} />
                ) : hasVolume ? (
                  <div className="h-72">
                    <ResponsiveContainer height="100%" width="100%">
                      <LineChart
                        data={chartData}
                        margin={{ bottom: 4, left: 0, right: 12, top: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          axisLine={false}
                          dataKey="label"
                          interval="preserveStartEnd"
                          minTickGap={28}
                          tickLine={false}
                        />
                        <YAxis
                          axisLine={false}
                          domain={[0, "auto"]}
                          tickFormatter={(value) => `${value}%`}
                          tickLine={false}
                          width={42}
                        />
                        <Tooltip
                          formatter={(value) =>
                            typeof value === "number"
                              ? formatRate(value)
                              : String(value ?? "")
                          }
                        />
                        <Legend />
                        <Line
                          dataKey="open_rate"
                          dot={false}
                          name={t.openRateSeries}
                          stroke="var(--chart-1)"
                          strokeWidth={2}
                          type="monotone"
                        />
                        <Line
                          dataKey="click_rate"
                          dot={false}
                          name={t.clickRateSeries}
                          stroke="var(--chart-3)"
                          strokeWidth={2}
                          type="monotone"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState message={t.noActivity(rangeDays)} />
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle>{t.recentEvents}</CardTitle>
            </CardHeader>
            <CardContent>
              {events.isPending ? (
                <LoadingState label={t.loadingRecent} />
              ) : recentEvents.length > 0 ? (
                <Table>
                  <caption className="sr-only">{t.recentCaption}</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.event}</TableHead>
                      <TableHead>{t.recipient}</TableHead>
                      <TableHead>{t.when}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentEvents.map((event) => (
                      <TableRow key={event.id}>
                        <TableCell>
                          <StatusBadge value={event.event_type} />
                        </TableCell>
                        <TableCell className="max-w-64 truncate">
                          {event.subscriber_email}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatEventDate(event, locale, t.unknown)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState message={t.noRecent} />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="deliverability" className="grid gap-5">
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <HeroMetric
              detail={rateDetail(
                analytics.isPending,
                totals?.delivery_rate,
                t,
              )}
              icon={<CheckCircle2 className="size-4" />}
              label={t.deliveryRate}
              tone="accent"
              value={
                analytics.isPending
                  ? "…"
                  : formatRate(totals?.delivery_rate ?? 0)
              }
            />
            <HeroMetric
              detail={rateDetail(
                analytics.isPending,
                totals?.bounce_rate,
                t,
              )}
              icon={<Ban className="size-4" />}
              label={t.bounceRate}
              value={
                analytics.isPending
                  ? "…"
                  : formatRate(totals?.bounce_rate ?? 0)
              }
            />
            <MetricCard
              detail={rateDetail(
                analytics.isPending,
                totals?.complaint_rate,
                t,
              )}
              icon={<ShieldAlert className="size-4 text-orange-600" />}
              label={t.complained}
              value={metricValue(analytics.isPending, totals?.complained)}
            />
            <MetricCard
              detail={rateDetail(
                analytics.isPending,
                totals?.unsubscribe_rate,
                t,
              )}
              icon={<UserMinus className="size-4 text-muted-foreground" />}
              label={t.unsubscribed}
              value={metricValue(analytics.isPending, totals?.unsubscribed)}
            />
          </section>

          <Card className="rounded-lg border-dashed">
            <CardContent className="flex items-start gap-3 py-4 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              <p>{t.trendFootnote}</p>
            </CardContent>
          </Card>

          <section className="grid gap-4 xl:grid-cols-2">
            <BreakdownCard
              analytics={analytics.data}
              kind="domain"
              loading={analytics.isPending}
              t={t}
            />
            <BreakdownCard
              analytics={analytics.data}
              kind="provider"
              loading={analytics.isPending}
              t={t}
            />
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function HeroMetric({
  detail,
  icon,
  label,
  tone = "default",
  value,
}: {
  detail?: string;
  icon?: ReactNode;
  label: string;
  tone?: "default" | "accent";
  value: ReactNode;
}) {
  return (
    <Card
      className={cn(
        "rounded-lg py-4",
        tone === "accent" && "border-primary/20 bg-primary/[0.03]",
      )}
    >
      <CardHeader className="flex-row items-center justify-between gap-2 px-4">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
        <span
          className={cn(
            "text-muted-foreground",
            tone === "accent" && "text-primary",
          )}
        >
          {icon}
        </span>
      </CardHeader>
      <CardContent className="px-4">
        <div className="text-3xl font-semibold tracking-tight">{value}</div>
        {detail ? (
          <div className="mt-1 text-xs text-muted-foreground">{detail}</div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ChannelBar({
  campaign,
  flow,
  labels,
}: {
  campaign: number;
  flow: number;
  labels: { campaigns: string; flows: string };
}) {
  const total = campaign + flow;
  const campaignPct = total > 0 ? (campaign / total) * 100 : 0;
  const flowPct = total > 0 ? (flow / total) * 100 : 0;
  return (
    <div className="grid gap-2">
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        <div
          className="bg-[var(--chart-1)]"
          style={{ width: `${campaignPct}%` }}
          title={labels.campaigns}
        />
        <div
          className="bg-[var(--chart-3)]"
          style={{ width: `${flowPct}%` }}
          title={labels.flows}
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{labels.campaigns}</span>
        <span>{labels.flows}</span>
      </div>
    </div>
  );
}

function ChannelStat({
  label,
  revenue,
  share,
}: {
  label: string;
  revenue: string;
  share: number;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{formatRate(share)}</p>
      </div>
      <p className="text-sm font-semibold">{revenue}</p>
    </div>
  );
}

function AttributionTable({
  currency,
  empty,
  loading,
  locale,
  names,
  rows,
  t,
  title,
  totalRevenue,
}: {
  currency: string;
  empty: string;
  loading: boolean;
  locale: UiLocale;
  names: Map<string, string>;
  rows: Array<{ id: string; orders: number; revenue: number }>;
  t: DashCopy;
  title: string;
  totalRevenue: number;
}) {
  return (
    <Card className="rounded-lg">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <LoadingState label={t.calculating} />
        ) : rows.length === 0 ? (
          <EmptyState message={empty} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.name}</TableHead>
                <TableHead className="text-right">{t.orders}</TableHead>
                <TableHead className="text-right">{t.revenue}</TableHead>
                <TableHead className="text-right">{t.share}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, 8).map((row) => {
                const share =
                  totalRevenue > 0 ? (row.revenue / totalRevenue) * 100 : 0;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-48 truncate font-medium">
                      {names.get(row.id) ?? t.unnamed}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.orders.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatMoney(row.revenue, currency, locale)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {formatRate(share)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function BreakdownCard({
  analytics,
  kind,
  loading,
  t,
}: {
  analytics?: DeliverabilityAnalytics;
  kind: "domain" | "provider";
  loading: boolean;
  t: DashCopy;
}) {
  const rows =
    kind === "domain"
      ? (analytics?.domains ?? [])
      : (analytics?.providers ?? []);
  const title = kind === "domain" ? t.domainHealth : t.providerHealth;
  const kindWord = kind === "domain" ? t.domainWord : t.providerWord;

  return (
    <Card className="rounded-lg">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <p className="text-xs text-muted-foreground">
          {kind === "domain" ? t.domainHint : t.providerHint}
        </p>
      </CardHeader>
      <CardContent>
        {loading ? (
          <LoadingState label={t.loadingBreakdown(kindWord)} />
        ) : rows.length > 0 ? (
          <Table>
            <caption className="sr-only">{title}</caption>
            <TableHeader>
              <TableRow>
                <TableHead>
                  {kind === "domain" ? t.domain : t.provider}
                </TableHead>
                <TableHead className="text-right">{t.sent}</TableHead>
                <TableHead className="text-right">{t.delivered}</TableHead>
                <TableHead className="text-right">{t.opened}</TableHead>
                <TableHead className="text-right">{t.clicked}</TableHead>
                <TableHead className="text-right">{t.bounced}</TableHead>
                <TableHead className="text-right">{t.complaints}</TableHead>
                {kind === "domain" ? (
                  <TableHead className="text-right">{t.unsubscribed}</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const name =
                  kind === "domain"
                    ? "domain" in row
                      ? row.domain
                      : ""
                    : "provider" in row
                      ? row.provider
                      : "";
                return (
                  <TableRow key={name}>
                    <TableCell className="font-medium capitalize">
                      {name}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCount(row.sent)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCountAndRate(row.delivered, row.delivery_rate)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCountAndRate(row.opened, row.open_rate)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCountAndRate(row.clicked, row.click_rate)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCountAndRate(row.bounced, row.bounce_rate)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCountAndRate(row.complained, row.complaint_rate)}
                    </TableCell>
                    {kind === "domain" ? (
                      <TableCell className="text-right">
                        {formatCountAndRate(
                          row.unsubscribed,
                          row.unsubscribe_rate,
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState message={t.noKindActivity(kindWord)} />
        )}
      </CardContent>
    </Card>
  );
}

function buildAudienceTrend(
  analytics: DeliverabilityAnalytics | undefined,
  days: number,
  locale: UiLocale,
) {
  const byDate = new Map(
    (analytics?.audience?.daily ?? []).map((row) => [row.date, row]),
  );
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const dateLocale = locale === "zh" ? "zh-CN" : "en-US";
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(today);
    date.setUTCDate(today.getUTCDate() - (days - index - 1));
    const key = date.toISOString().slice(0, 10);
    const row = byDate.get(key);
    return {
      date: key,
      label: new Intl.DateTimeFormat(dateLocale, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(date),
      net: row?.net ?? 0,
      subscribed: row?.subscribed ?? 0,
      unsubscribed: row?.unsubscribed ?? 0,
    };
  });
}

function buildDailyTrend(
  analytics: DeliverabilityAnalytics | undefined,
  days: number,
  locale: UiLocale,
) {
  const byDate = new Map(
    (analytics?.daily ?? []).map((row) => [row.date, row]),
  );
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const dateLocale = locale === "zh" ? "zh-CN" : "en-US";

  return Array.from({ length: days }, (_, index) => {
    const date = new Date(today);
    date.setUTCDate(today.getUTCDate() - (days - index - 1));
    const key = date.toISOString().slice(0, 10);
    const counts = byDate.get(key) ?? emptyCounts;
    const sent = counts.sent || 0;
    return {
      ...counts,
      click_rate: sent > 0 ? (counts.clicked / sent) * 100 : 0,
      date: key,
      label: new Intl.DateTimeFormat(dateLocale, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(date),
      open_rate: sent > 0 ? (counts.opened / sent) * 100 : 0,
    };
  });
}

function metricValue(loading: boolean, value: number | undefined) {
  return loading ? "…" : formatCount(value ?? 0);
}

function rateDetail(
  loading: boolean,
  rate: number | undefined,
  t: DashCopy,
) {
  return loading
    ? t.calculating
    : `${formatRate(rate ?? 0)} ${t.ofSent}`;
}

function formatCount(value: number) {
  return value.toLocaleString();
}

function formatRate(value: number) {
  return `${value.toLocaleString(undefined, {
    maximumFractionDigits: 1,
    minimumFractionDigits: value > 0 && value < 10 ? 1 : 0,
  })}%`;
}

function formatCountAndRate(count: number, rate: number) {
  return `${formatCount(count)} · ${formatRate(rate)}`;
}

function formatMoney(value: number, currency: string, locale: UiLocale) {
  try {
    return new Intl.NumberFormat(locale === "zh" ? "zh-NZ" : "en-NZ", {
      currency,
      maximumFractionDigits: 2,
      style: "currency",
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString(undefined, {
      maximumFractionDigits: 2,
    })}`;
  }
}

function formatUtcDate(value: string, locale: UiLocale) {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(value));
}

function formatEventDate(
  event: EmailEvent,
  locale: UiLocale,
  fallback: string,
) {
  return event.created_at
    ? new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
      }).format(new Date(event.created_at))
    : fallback;
}
