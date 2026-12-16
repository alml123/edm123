"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import {
  MousePointerClick,
  RefreshCw,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { adminFetch, jsonBody } from "../../admin-api";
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../../../../components/ui/tabs";
import { cn } from "../../../../lib/utils";
import { useDocumentLocale, type UiLocale } from "../../use-document-locale";

export interface RevenueAttributionReport {
  by_campaign: {
    campaign_id: string;
    name: string;
    orders: number;
    revenue: number;
    revenue_per_recipient: number;
    sent: number;
    sent_at: string | null;
    status: string | null;
  }[];
  by_flow: {
    flow_id: string;
    name: string;
    orders: number;
    revenue: number;
    status: string | null;
  }[];
  by_flow_step: {
    flow_id: string;
    flow_name: string;
    orders: number;
    revenue: number;
    step_key: string | null;
    template_id: string | null;
    template_name: string | null;
  }[];
  currency: string;
  daily: { attributed_revenue: number; date: string; store_revenue: number }[];
  last_computed_at: string | null;
  model: string;
  range: { from: string; to: string };
  recent_orders: {
    attribution?: "click" | "discount_code";
    campaign_id: string | null;
    click_url: string | null;
    clicked_at: string;
    discount_code?: string | null;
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
  }[];
  timezone: string;
  totals: {
    attributed_orders: number;
    attributed_revenue: number;
    campaign_revenue: number;
    click_orders?: number;
    code_orders?: number;
    code_revenue?: number;
    flow_revenue: number;
    share_of_store_revenue: number;
    store_orders: number;
    store_revenue: number;
  };
  window_days: number;
}

const RANGES = [7, 30, 90] as const;

const copy = {
  zh: {
    title: "收入归因",
    description:
      "每一笔 Shopify 订单归到带来它的那封邮件：活动、流程、流程里的每一步。只计真人点击，按店铺完全隔离。",
    days: (d: number) => `近 ${d} 天`,
    recompute: "重新计算",
    recomputed: (n: number) => `已重新计算，${n} 笔订单有归因`,
    failed: "操作失败",
    noStore: "请先在顶部选择店铺。",
    loading: "正在加载归因数据",
    emailRevenue: "邮件带来的收入",
    ofStore: (pct: number) => `占店铺销售额 ${pct}%`,
    orders: "归因订单",
    ofStoreOrders: (n: number) => `店铺共 ${n} 笔订单`,
    orderSplit: (clicks: number, codes: number) =>
      `点击 ${clicks} · 折扣码 ${codes}`,
    viaClick: "点击",
    viaCode: (code: string) => `折扣码 ${code}`,
    sentToOrder: "邮件发送 → 下单",
    storeRevenue: "店铺销售额",
    split: "活动 / 流程",
    splitDetail: (c: string, f: string) => `活动 ${c} · 流程 ${f}`,
    trend: "每日收入",
    trendHint: "店铺销售额 vs 邮件归因收入（新西兰时间）",
    storeSeries: "店铺销售额",
    attrSeries: "邮件归因",
    tabFlows: "流程",
    tabSteps: "流程每封邮件",
    tabCampaigns: "活动",
    tabOrders: "归因订单明细",
    name: "名称",
    flow: "流程",
    email: "邮件",
    step: "步骤",
    revenue: "收入",
    ordersCol: "订单",
    share: "占邮件收入",
    sent: "发送",
    rpr: "每收件人收入",
    sentAt: "发送时间",
    order: "订单",
    customer: "客户",
    source: "来源",
    clicked: "点击 → 下单",
    hours: (h: number) =>
      h < 1 ? `${Math.max(1, Math.round(h * 60))} 分钟` : `${h} 小时`,
    campaign: "活动",
    flowBadge: "流程",
    none: "这段时间还没有归因订单。",
    stepN: (key: string) => `第 ${key} 步`,
    model: "归因规则",
    modelBody: (days: number) =>
      `最后一次真人点击 · ${days} 天窗口。打开不计入（Apple 隐私保护和 Gmail 预取会制造假打开）；机器点击（安全扫描、秒级连点、发送后 10 秒内）全部排除。点击的邮件必须属于下单的同一家店铺。没有点击时，按折扣码兜底：订单用的码出现在 ${days} 天内同一家店发给这位客户的邮件里（模板里的固定码，或 Ermes 为这次流程生成的专属码），就归给最近那封邮件，单独标注「折扣码」。已取消和测试订单不计入，金额为退款后的实际金额。下单后实时计算，每 10 分钟全量校正一次。`,
    updated: "最近计算",
    statusLabels: {
      live: "运行中",
      draft: "草稿",
      paused: "已暂停",
      archived: "已归档",
      sent: "已发送",
      scheduled: "已排期",
      sending: "发送中",
      failed: "失败",
    } as Record<string, string>,
  },
  en: {
    title: "Revenue attribution",
    description:
      "Every Shopify order tied to the email that drove it: campaigns, flows, and each email inside a flow. Human clicks only, strictly per store.",
    days: (d: number) => `${d} days`,
    recompute: "Recompute",
    recomputed: (n: number) => `Recomputed: ${n} orders attributed`,
    failed: "Action failed",
    noStore: "Choose a store at the top first.",
    loading: "Loading attribution",
    emailRevenue: "Email-driven revenue",
    ofStore: (pct: number) => `${pct}% of store revenue`,
    orders: "Attributed orders",
    ofStoreOrders: (n: number) => `of ${n} store orders`,
    orderSplit: (clicks: number, codes: number) =>
      `Clicks ${clicks} · Discount codes ${codes}`,
    viaClick: "Click",
    viaCode: (code: string) => `Code ${code}`,
    sentToOrder: "Email sent → order",
    storeRevenue: "Store revenue",
    split: "Campaigns / flows",
    splitDetail: (c: string, f: string) => `Campaigns ${c} · Flows ${f}`,
    trend: "Daily revenue",
    trendHint: "Store revenue vs email-attributed revenue (NZ time)",
    storeSeries: "Store revenue",
    attrSeries: "Email attributed",
    tabFlows: "Flows",
    tabSteps: "Flow emails",
    tabCampaigns: "Campaigns",
    tabOrders: "Attributed orders",
    name: "Name",
    flow: "Flow",
    email: "Email",
    step: "Step",
    revenue: "Revenue",
    ordersCol: "Orders",
    share: "Share of email revenue",
    sent: "Sent",
    rpr: "Revenue / recipient",
    sentAt: "Sent",
    order: "Order",
    customer: "Customer",
    source: "Source",
    clicked: "Click → order",
    hours: (h: number) =>
      h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h} h`,
    campaign: "Campaign",
    flowBadge: "Flow",
    none: "No attributed orders in this range yet.",
    stepN: (key: string) => `Step ${key}`,
    model: "Attribution rules",
    modelBody: (days: number) =>
      `Last human click · ${days}-day window. Opens never count (Apple Privacy Protection and Gmail prefetch fake them); machine clicks (security scanners, click bursts, clicks within 10s of send) are excluded. The clicked email must belong to the same store as the order. With no click, a discount code is the fallback: if the order's code appeared in an email this store sent that customer within ${days} days (a fixed code in the template, or a unique code Ermes generated for that flow run), the latest such email gets the credit, labelled "Code". Cancelled and test orders are excluded; revenue is net of refunds. Computed the moment an order lands and re-checked every 10 minutes.`,
    updated: "Last computed",
    statusLabels: {} as Record<string, string>,
  },
} as const;

function formatMoney(value: number, currency: string, locale: UiLocale) {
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

function formatDateTime(value: string, locale: UiLocale) {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-NZ", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "Pacific/Auckland",
  }).format(new Date(value));
}

/** "0" -> "1", "2.true_branch.0" -> "3 › 1" (1-based, human readable). */
function humanStep(key: string | null) {
  if (!key) return "—";
  return key
    .split(".")
    .filter((part) => /^\d+$/.test(part))
    .map((part) => String(Number(part) + 1))
    .join(" › ");
}

export function useRevenueAttribution(days: number) {
  const storeId = useOptionalStoreScope()?.storeId ?? null;
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ attribution: RevenueAttributionReport }>(
        `revenue-attribution?days=${days}&store_id=${encodeURIComponent(storeId ?? "")}`,
      ).then((data) => data.attribution),
    queryKey: ["messaging", "revenue-attribution", storeId, days],
    refetchInterval: 60_000,
  });
}

export default function AttributionPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const storeId = useOptionalStoreScope()?.storeId ?? null;
  const [days, setDays] = useState<number>(30);
  const report = useRevenueAttribution(days);
  const queryClient = useQueryClient();
  const data = report.data;
  const money = (value: number) =>
    formatMoney(value, data?.currency ?? "NZD", locale);

  const recompute = useMutation({
    mutationFn: () =>
      adminFetch<{ attributed: number }>("revenue-attribution/recompute", {
        ...jsonBody({ store_id: storeId }),
      }),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t.failed),
    onSuccess: (result) => {
      toast.success(t.recomputed(Number(result.attributed ?? 0)));
      void queryClient.invalidateQueries({
        queryKey: ["messaging", "revenue-attribution"],
      });
    },
  });

  const statusLabel = (status: string | null) =>
    status ? (t.statusLabels[status] ?? status) : null;

  const header = (
    <PageHeader
      actions={
        <>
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
          <Button
            disabled={!storeId || recompute.isPending}
            onClick={() => recompute.mutate()}
            size="sm"
            variant="outline"
          >
            <RefreshCw
              className={cn("size-4", recompute.isPending && "animate-spin")}
            />
            {t.recompute}
          </Button>
        </>
      }
      description={t.description}
      title={t.title}
    />
  );

  if (!storeId) {
    return (
      <div className="grid gap-6">
        {header}
        <EmptyState message={t.noStore} />
      </div>
    );
  }
  if (report.isError) {
    return (
      <div className="grid gap-6">
        {header}
        <ErrorState
          error={report.error}
          onRetry={() => void report.refetch()}
        />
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

  const totals = data.totals;
  const emailRevenue = totals.attributed_revenue || 0;
  const pctOfEmail = (value: number) =>
    emailRevenue > 0
      ? `${Math.round((value / emailRevenue) * 1000) / 10}%`
      : "—";
  const chartData = data.daily.map((row) => ({
    ...row,
    label: row.date.slice(5),
  }));

  return (
    <div className="grid gap-6">
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          detail={t.ofStore(totals.share_of_store_revenue)}
          icon={<Wallet className="size-4 text-muted-foreground" />}
          label={t.emailRevenue}
          value={money(emailRevenue)}
        />
        <MetricCard
          detail={
            totals.code_orders
              ? `${t.orderSplit(
                  totals.click_orders ??
                    totals.attributed_orders - totals.code_orders,
                  totals.code_orders,
                )} · ${t.ofStoreOrders(totals.store_orders)}`
              : t.ofStoreOrders(totals.store_orders)
          }
          icon={<ShoppingBag className="size-4 text-muted-foreground" />}
          label={t.orders}
          value={totals.attributed_orders.toLocaleString()}
        />
        <MetricCard
          detail={t.splitDetail(
            pctOfEmail(totals.campaign_revenue),
            pctOfEmail(totals.flow_revenue),
          )}
          icon={<MousePointerClick className="size-4 text-muted-foreground" />}
          label={t.split}
          value={`${money(totals.campaign_revenue)} / ${money(totals.flow_revenue)}`}
        />
        <MetricCard
          label={t.storeRevenue}
          value={money(totals.store_revenue)}
        />
      </div>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle>{t.trend}</CardTitle>
          <p className="text-sm text-muted-foreground">{t.trendHint}</p>
        </CardHeader>
        <CardContent>
          {chartData.length ? (
            <div className="h-72">
              <ResponsiveContainer height="100%" width="100%">
                <AreaChart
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
                  <YAxis axisLine={false} tickLine={false} width={56} />
                  <Tooltip formatter={(value) => money(Number(value ?? 0))} />
                  <Legend />
                  <Area
                    dataKey="store_revenue"
                    fill="var(--chart-2)"
                    fillOpacity={0.12}
                    name={t.storeSeries}
                    stroke="var(--chart-2)"
                    strokeWidth={1.5}
                    type="monotone"
                  />
                  <Area
                    dataKey="attributed_revenue"
                    fill="var(--chart-1)"
                    fillOpacity={0.28}
                    name={t.attrSeries}
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    type="monotone"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState message={t.none} />
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="flows">
        <TabsList>
          <TabsTrigger value="flows">{t.tabFlows}</TabsTrigger>
          <TabsTrigger value="steps">{t.tabSteps}</TabsTrigger>
          <TabsTrigger value="campaigns">{t.tabCampaigns}</TabsTrigger>
          <TabsTrigger value="orders">{t.tabOrders}</TabsTrigger>
        </TabsList>

        <TabsContent value="flows">
          <Card className="rounded-lg">
            <CardContent className="pt-4">
              {data.by_flow.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.flow}</TableHead>
                      <TableHead className="text-right">{t.revenue}</TableHead>
                      <TableHead className="text-right">
                        {t.ordersCol}
                      </TableHead>
                      <TableHead className="text-right">{t.share}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.by_flow.map((row) => (
                      <TableRow key={row.flow_id}>
                        <TableCell>
                          <a
                            className="font-medium hover:underline"
                            href={`/messaging/flows/${row.flow_id}`}
                          >
                            {row.name}
                          </a>
                          {statusLabel(row.status) ? (
                            <Badge className="ml-2" variant="outline">
                              {statusLabel(row.status)}
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money(row.revenue)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.orders}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {pctOfEmail(row.revenue)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState message={t.none} />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="steps">
          <Card className="rounded-lg">
            <CardContent className="pt-4">
              {data.by_flow_step.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.email}</TableHead>
                      <TableHead>{t.flow}</TableHead>
                      <TableHead>{t.step}</TableHead>
                      <TableHead className="text-right">{t.revenue}</TableHead>
                      <TableHead className="text-right">
                        {t.ordersCol}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.by_flow_step.map((row) => (
                      <TableRow
                        key={`${row.flow_id}:${row.step_key}:${row.template_id}`}
                      >
                        <TableCell className="font-medium">
                          {row.template_name ?? row.template_id ?? "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {row.flow_name}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {row.step_key
                            ? t.stepN(humanStep(row.step_key))
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money(row.revenue)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.orders}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState message={t.none} />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="campaigns">
          <Card className="rounded-lg">
            <CardContent className="pt-4">
              {data.by_campaign.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.name}</TableHead>
                      <TableHead>{t.sentAt}</TableHead>
                      <TableHead className="text-right">{t.revenue}</TableHead>
                      <TableHead className="text-right">
                        {t.ordersCol}
                      </TableHead>
                      <TableHead className="text-right">{t.sent}</TableHead>
                      <TableHead className="text-right">{t.rpr}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.by_campaign.map((row) => (
                      <TableRow key={row.campaign_id}>
                        <TableCell className="font-medium">
                          {row.name}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {row.sent_at
                            ? formatDateTime(row.sent_at, locale)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money(row.revenue)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.orders}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.sent ? row.sent.toLocaleString() : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.sent ? money(row.revenue_per_recipient) : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState message={t.none} />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="orders">
          <Card className="rounded-lg">
            <CardContent className="pt-4">
              {data.recent_orders.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.order}</TableHead>
                      <TableHead>{t.customer}</TableHead>
                      <TableHead>{t.source}</TableHead>
                      <TableHead>{t.clicked}</TableHead>
                      <TableHead className="text-right">{t.revenue}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.recent_orders.map((row) => (
                      <TableRow key={row.order_id}>
                        <TableCell>
                          <div className="font-medium">
                            {row.order_name ?? row.order_id}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {formatDateTime(row.order_at, locale)}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {row.customer_email}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">
                              {row.source_type === "campaign"
                                ? t.campaign
                                : t.flowBadge}
                            </Badge>
                            <span>{row.source_name}</span>
                          </div>
                          <div className="mt-1">
                            <Badge
                              variant={
                                row.attribution === "discount_code"
                                  ? "secondary"
                                  : "outline"
                              }
                            >
                              {row.attribution === "discount_code"
                                ? t.viaCode(row.discount_code ?? "")
                                : t.viaClick}
                            </Badge>
                          </div>
                          {row.source_type === "flow" && row.template_name ? (
                            <div className="mt-1 text-xs text-muted-foreground">
                              {row.template_name}
                              {row.flow_step_key
                                ? ` · ${t.stepN(humanStep(row.flow_step_key))}`
                                : ""}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell
                          className="text-muted-foreground"
                          title={
                            row.attribution === "discount_code"
                              ? t.sentToOrder
                              : (row.click_url ?? undefined)
                          }
                        >
                          {t.hours(row.hours_to_purchase)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money(row.revenue)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState message={t.none} />
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle className="text-sm">{t.model}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground">
          <p>{t.modelBody(data.window_days)}</p>
          {data.last_computed_at ? (
            <p className="text-xs">
              {t.updated}:{" "}
              {formatDistanceToNowStrict(new Date(data.last_computed_at), {
                addSuffix: true,
              })}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
