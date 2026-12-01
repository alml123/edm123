"use client";

import {
  Activity,
  Ban,
  CheckCircle2,
  DollarSign,
  Download,
  Eye,
  Mail,
  MousePointerClick,
  ShoppingBag,
  ShieldAlert,
  UserMinus,
  Users,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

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
import { downloadMessagingDesigns } from "../../download-designs";
import {
  useDashboardStats,
  useDeliverabilityAnalytics,
  useEmailEvents,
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
    title: "消息分析",
    description:
      "送达健康度、店铺销售与邮件归因（点击优先，否则打开，默认 5 天窗口）。",
    salesTitle: "销售与归因",
    salesHint: "来自 Shopify 订单；归因需先有打开/点击事件。",
    revenue: "销售额",
    orders: "订单数",
    aov: "客单价",
    buyers: "下单客户",
    attributedRevenue: "归因收入",
    attributedOrders: "归因订单",
    lifetimeBuyers: "有消费客户",
    avgSpent: "平均累计消费",
    topCustomers: "区间消费 Top 客户",
    noCustomers: "该区间暂无带邮箱的订单。",
    preparingDownload: "准备下载…",
    downloadDesigns: "下载全部设计",
    rangeAria: "分析日期范围",
    downloaded: (templates: number, forms: number) =>
      `已下载 ${templates} 个模板与 ${forms} 个表单。`,
    downloadFailed: "无法下载设计资源。",
    rateBaseline: "比率基准",
    sent: "已发送",
    delivered: "已送达",
    opened: "已打开",
    clicked: "已点击",
    bounced: "退回",
    complained: "投诉",
    unsubscribed: "退订",
    dailyTrend: "每日送达趋势",
    rangeHint: (from: string, to: string) => `${from}–${to} · UTC`,
    lastDays: (days: number) => `近 ${days} 天 · UTC`,
    trendFootnote:
      "。计数按事件类型去重；所有比率以已发送为分母。打开与点击仅供参考，因邮件客户端可能拦截或预取追踪像素。",
    loadingTrend: "加载送达趋势",
    noActivity: (days: number) =>
      `近 ${days} 天没有送达或退订活动。`,
    profiles: "资料库",
    activeSubscribers: "有效订阅者",
    flows: "自动化",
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
    ofSent: "占已发送",
    unknown: "未知",
  },
  en: {
    title: "Messaging analytics",
    description:
      "Delivery health, store sales, and email attribution (click preferred, else open; 5-day window).",
    salesTitle: "Sales & attribution",
    salesHint: "From Shopify orders; attribution needs open/click events first.",
    revenue: "Revenue",
    orders: "Orders",
    aov: "AOV",
    buyers: "Buyers",
    attributedRevenue: "Attributed revenue",
    attributedOrders: "Attributed orders",
    lifetimeBuyers: "Buyers with spend",
    avgSpent: "Avg lifetime spend",
    topCustomers: "Top customers in range",
    noCustomers: "No emailed orders in this range yet.",
    preparingDownload: "Preparing download…",
    downloadDesigns: "Download all designs",
    rangeAria: "Analytics date range",
    downloaded: (templates: number, forms: number) =>
      `Downloaded ${templates} templates and ${forms} forms.`,
    downloadFailed: "Could not download designs.",
    rateBaseline: "Rate baseline",
    sent: "Sent",
    delivered: "Delivered",
    opened: "Opened",
    clicked: "Clicked",
    bounced: "Bounced",
    complained: "Complained",
    unsubscribed: "Unsubscribed",
    dailyTrend: "Daily delivery trend",
    rangeHint: (from: string, to: string) => `${from}–${to} · UTC`,
    lastDays: (days: number) => `Last ${days} days · UTC`,
    trendFootnote:
      ". Counts are unique by event type; all rates use sent as the denominator. Opens and clicks are directional because clients may block or prefetch tracking pixels.",
    loadingTrend: "Loading delivery trend",
    noActivity: (days: number) =>
      `No delivery or unsubscribe activity in the last ${days} days.`,
    profiles: "Profiles",
    activeSubscribers: "Active subscribers",
    flows: "Flows",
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
    ofSent: "of sent",
    unknown: "unknown",
  },
} as const;

type DashCopy = (typeof copy)[UiLocale];

export default function DashboardPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const [rangeDays, setRangeDays] = useState<(typeof rangeOptions)[number]>(30);
  const [isDownloadingDesigns, setIsDownloadingDesigns] = useState(false);
  const analytics = useDeliverabilityAnalytics(rangeDays);
  const sales = useSalesAnalytics(rangeDays);
  const stats = useDashboardStats();
  const events = useEmailEvents();

  const totals = analytics.data?.totals;
  const salesTotals = sales.data?.totals;
  const attribution = sales.data?.attribution;
  const chartData = buildDailyTrend(analytics.data, rangeDays, locale);
  const recentEvents = (events.data ?? []).slice(0, 8);
  const subscriberCount = stats.data?.subscribers ?? 0;
  const activeSubscribers = stats.data?.active_subscribers ?? 0;
  const loadError =
    analytics.error ?? sales.error ?? stats.error ?? events.error;

  async function handleDownloadDesigns() {
    setIsDownloadingDesigns(true);
    try {
      const result = await downloadMessagingDesigns();
      toast.success(t.downloaded(result.templateCount, result.formCount));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.downloadFailed,
      );
    } finally {
      setIsDownloadingDesigns(false);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <>
            <Button
              disabled={isDownloadingDesigns}
              onClick={() => void handleDownloadDesigns()}
              variant="outline"
            >
              <Download className="size-4" />
              {isDownloadingDesigns ? t.preparingDownload : t.downloadDesigns}
            </Button>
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
          </>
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
            ]);
          }}
        />
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
        <MetricCard
          detail={t.rateBaseline}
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
          detail={rateDetail(analytics.isPending, totals?.open_rate, t)}
          icon={<Eye className="size-4 text-blue-600" />}
          label={t.opened}
          value={metricValue(analytics.isPending, totals?.opened)}
        />
        <MetricCard
          detail={rateDetail(analytics.isPending, totals?.click_rate, t)}
          icon={<MousePointerClick className="size-4 text-indigo-600" />}
          label={t.clicked}
          value={metricValue(analytics.isPending, totals?.clicked)}
        />
        <MetricCard
          detail={rateDetail(analytics.isPending, totals?.bounce_rate, t)}
          icon={<Ban className="size-4 text-red-600" />}
          label={t.bounced}
          value={metricValue(analytics.isPending, totals?.bounced)}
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

      <section className="grid gap-4">
        <div>
          <h2 className="text-base font-semibold">{t.salesTitle}</h2>
          <p className="text-xs text-muted-foreground">{t.salesHint}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          <MetricCard
            icon={<DollarSign className="size-4 text-emerald-600" />}
            label={t.revenue}
            value={
              sales.isPending
                ? "…"
                : `${sales.data?.currency ?? "NZD"} ${Number(
                    salesTotals?.revenue ?? 0,
                  ).toLocaleString()}`
            }
          />
          <MetricCard
            icon={<ShoppingBag className="size-4 text-muted-foreground" />}
            label={t.orders}
            value={metricValue(sales.isPending, salesTotals?.orders)}
          />
          <MetricCard
            icon={<ShoppingBag className="size-4 text-muted-foreground" />}
            label={t.aov}
            value={
              sales.isPending
                ? "…"
                : Number(salesTotals?.aov ?? 0).toLocaleString()
            }
          />
          <MetricCard
            icon={<Users className="size-4 text-muted-foreground" />}
            label={t.buyers}
            value={metricValue(sales.isPending, salesTotals?.buyers)}
          />
          <MetricCard
            icon={<DollarSign className="size-4 text-indigo-600" />}
            label={t.attributedRevenue}
            value={
              sales.isPending
                ? "…"
                : Number(attribution?.attributed_revenue ?? 0).toLocaleString()
            }
          />
          <MetricCard
            icon={<Mail className="size-4 text-indigo-600" />}
            label={t.attributedOrders}
            value={metricValue(
              sales.isPending,
              attribution?.attributed_orders,
            )}
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {t.lifetimeBuyers}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              <p className="text-2xl font-semibold">
                {sales.isPending
                  ? "…"
                  : Number(
                      sales.data?.lifetime.buyers_with_spend ?? 0,
                    ).toLocaleString()}
              </p>
              <p className="text-sm text-muted-foreground">
                {t.avgSpent}:{" "}
                {sales.isPending
                  ? "…"
                  : Number(sales.data?.lifetime.avg_spent ?? 0).toLocaleString()}
              </p>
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
                          {row.spent.toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle>{t.dailyTrend}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {analytics.data
              ? t.rangeHint(
                  formatUtcDate(analytics.data.range.from, locale),
                  formatUtcDate(analytics.data.range.to, locale),
                )
              : t.lastDays(rangeDays)}
            {t.trendFootnote}
          </p>
        </CardHeader>
        <CardContent>
          {analytics.isPending ? (
            <LoadingState label={t.loadingTrend} />
          ) : totals?.sent ||
            totals?.unsubscribed ||
            totals?.bounced ||
            totals?.complained ? (
            <div className="h-96">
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
                    minTickGap={24}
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
                  <Line
                    dataKey="sent"
                    dot={false}
                    name={t.sent}
                    stroke="var(--chart-2)"
                    strokeWidth={2}
                    type="monotone"
                  />
                  <Line
                    dataKey="delivered"
                    dot={false}
                    name={t.delivered}
                    stroke="var(--chart-4)"
                    strokeWidth={2}
                    type="monotone"
                  />
                  <Line
                    dataKey="opened"
                    dot={false}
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
                  <Line
                    dataKey="bounced"
                    dot={false}
                    name={t.bounced}
                    stroke="var(--destructive)"
                    strokeWidth={2}
                    type="monotone"
                  />
                  <Line
                    dataKey="complained"
                    dot={false}
                    name={t.complained}
                    stroke="#ea580c"
                    strokeDasharray="4 3"
                    strokeWidth={2}
                    type="monotone"
                  />
                  <Line
                    dataKey="unsubscribed"
                    dot={false}
                    name={t.unsubscribed}
                    stroke="#71717a"
                    strokeDasharray="4 3"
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

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          icon={<Users className="size-4 text-muted-foreground" />}
          label={t.profiles}
          value={subscriberCount}
        />
        <MetricCard
          icon={<Users className="size-4 text-muted-foreground" />}
          label={t.activeSubscribers}
          value={stats.isPending ? "…" : activeSubscribers}
        />
        <MetricCard
          icon={<Workflow className="size-4 text-muted-foreground" />}
          label={t.flows}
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
      </section>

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
    </div>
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
    return {
      ...(byDate.get(key) ?? emptyCounts),
      date: key,
      label: new Intl.DateTimeFormat(dateLocale, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(date),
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
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
}

function formatCountAndRate(count: number, rate: number) {
  return `${formatCount(count)} · ${formatRate(rate)}`;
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
