"use client";

import { format } from "date-fns";
import {
  BarChart3,
  ChevronRight,
  Copy,
  ListFilter,
  Mail,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Tags,
  TriangleAlert,
  WandSparkles,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { triggerLabel } from "../../trigger-catalog";

import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { JsonBlock } from "../../components/admin/json-block";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../../components/ui/dropdown-menu";
import { Input } from "../../../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../../components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../../../../components/ui/sheet";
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
import { adminFetch, jsonBody } from "../../admin-api";
import type {
  EmailFlow,
  EmailTemplate,
  FlowAnalytics,
  PerformanceRow,
} from "../../admin-types";
import {
  useDuplicateResource,
  useEmailFlowRuns,
  useEmailFlows,
  useEmailTemplates,
  useFlowDeliveryHistory,
  usePerformanceSummary,
} from "../../use-admin";
import { useMessagingCompatibility } from "../../contract";
import { useDocumentLocale, type UiLocale } from "../../use-document-locale";

const rangeOptions = [7, 30, 90] as const;

const copy = {
  zh: {
    title: "自动化",
    description: "可视化构建与管理自动化流程。打开流程即可在画布上编辑步骤。",
    newFlow: "新建流程",
    moreActions: "更多流程操作",
    installStarter: "安装入门流程",
    definitions: "定义",
    operations: "运行",
    searchFlows: "搜索流程",
    allStatuses: "全部状态",
    live: "已上线",
    draft: "草稿",
    disabled: "已停用",
    filters: "筛选",
    flowHealth: "流程健康",
    senderAlertsOnly: "仅显示发信告警",
    tags: "标签",
    clearFilters: "清除筛选",
    loadingFlows: "加载流程",
    name: "名称",
    status: "状态",
    steps: "步骤",
    sent: "发送",
    openRate: "打开率",
    clickRate: "点击率",
    revenue: "收入",
    revenuePerRecipient: "每收件人收入",
    placedOrders: "归因订单",
    rangeAria: "表现统计日期范围",
    lastDays: (days: number) => `近 ${days} 天`,
    updated: "更新时间",
    senderAlert: "发信告警",
    noMatch: "没有符合当前筛选条件的流程。",
    noFlows: "暂无流程。创建一个开始吧。",
    recipients: (n: number) => `${n.toLocaleString()} 人`,
    recentRuns: "最近运行",
    loadingRuns: "加载流程运行",
    flow: "流程",
    subscriber: "订阅者",
    started: "开始时间",
    context: "上下文",
    noRuns: "暂无流程运行。",
    testAFlow: "测试流程",
    selectAFlow: "选择流程",
    sendTestTrigger: "发送测试触发",
    testQueued: "测试触发已加入队列",
    testFailed: "测试触发失败",
    installConfirm:
      "创建缺失的入门流程，并为现有入门草稿应用标准安全排除？邮件步骤仍保持停用，不会发送。",
    startersCreated: (n: number) => `已创建 ${n} 个入门流程草稿`,
    legacyRetired: (n: number) => `已停用 ${n} 个旧版购后流程`,
    startersUpdated: (n: number) => `已为 ${n} 个入门流程更新安全排除`,
    alreadyInstalled: "所有入门流程均已安装",
    legacyRetained:
      "仍保留处于启用状态的旧版购后流程；发布合并流程后请停用它们。",
    installFailed: "无法安装入门流程",
    duplicate: "复制",
    duplicated: "流程已复制为草稿",
    duplicateFailed: "复制流程失败",
    performance: "表现",
    performanceDetail: "流程表现",
    performanceHint: "发送量、打开/点击，以及发给谁、是否打开。",
    recipientHistory: "收件历史",
    noRecipientHistory: "尚无收件记录。",
    openedAt: "打开时间",
    clickedAt: "点击时间",
    openEditor: "打开编辑器",
  },
  en: {
    title: "Flows",
    description:
      "Build and manage automation flows visually. Open a flow to edit its steps on the canvas.",
    newFlow: "New flow",
    moreActions: "More flow actions",
    installStarter: "Install starter flows",
    definitions: "Definitions",
    operations: "Operations",
    searchFlows: "Search flows",
    allStatuses: "All statuses",
    live: "Live",
    draft: "Draft",
    disabled: "Disabled",
    filters: "Filters",
    flowHealth: "Flow health",
    senderAlertsOnly: "Sender alerts only",
    tags: "Tags",
    clearFilters: "Clear filters",
    loadingFlows: "Loading flows",
    name: "Name",
    status: "Status",
    steps: "Steps",
    sent: "Sent",
    openRate: "Open rate",
    clickRate: "Click rate",
    revenue: "Revenue",
    revenuePerRecipient: "Revenue / recipient",
    placedOrders: "Placed orders",
    rangeAria: "Performance date range",
    lastDays: (days: number) => `Last ${days} days`,
    updated: "Updated",
    senderAlert: "Sender alert",
    noMatch: "No flows match the current filters.",
    noFlows: "No flows yet. Create one to get started.",
    recipients: (n: number) =>
      `${n.toLocaleString()} recipient${n === 1 ? "" : "s"}`,
    recentRuns: "Recent Runs",
    loadingRuns: "Loading flow runs",
    flow: "Flow",
    subscriber: "Subscriber",
    started: "Started",
    context: "Context",
    noRuns: "No flow runs yet.",
    testAFlow: "Test a flow",
    selectAFlow: "Select a flow",
    sendTestTrigger: "Send test trigger",
    testQueued: "Test trigger queued",
    testFailed: "Test trigger failed",
    installConfirm:
      "Create missing starter flows and apply the standard safety exclusions to existing starter drafts? Email steps remain disabled and nothing will send.",
    startersCreated: (n: number) =>
      `${n} starter flow${n === 1 ? "" : "s"} created as drafts`,
    legacyRetired: (n: number) =>
      `${n} legacy post-purchase flow${n === 1 ? "" : "s"} retired`,
    startersUpdated: (n: number) =>
      `${n} starter flow${n === 1 ? "" : "s"} updated with safety exclusions`,
    alreadyInstalled: "All starter flows are already installed",
    legacyRetained:
      "Active legacy post-purchase flows were retained; disable them after publishing the consolidated flow.",
    installFailed: "Starter flows could not be installed",
    duplicate: "Duplicate",
    duplicated: "Flow duplicated as draft",
    duplicateFailed: "Could not duplicate flow",
    performance: "Performance",
    performanceDetail: "Flow performance",
    performanceHint:
      "Sent volume, opens/clicks, and who was sent to — opened or not.",
    recipientHistory: "Recipient history",
    noRecipientHistory: "No recipient history yet.",
    openedAt: "Opened",
    clickedAt: "Clicked",
    openEditor: "Open editor",
  },
} as const;

type StatusFilter = "all" | "active" | "draft" | "paused";

type FlowListStep = {
  ab_test_enabled?: boolean;
  step_status?: "live" | "disabled";
  template_id?: string | null;
  type?: string;
};

function flowStatusLabel(
  status: EmailFlow["status"],
  t: (typeof copy)["zh"] | (typeof copy)["en"],
) {
  if (status === "active") return t.live;
  if (status === "paused") return t.disabled;
  return t.draft;
}

function flowStatusTone(status: EmailFlow["status"]) {
  if (status === "active") return { dot: "bg-emerald-600", tone: "active" };
  if (status === "paused") return { dot: "bg-red-600", tone: "failed" };
  return { dot: "bg-zinc-500", tone: "draft" };
}

function flowEmailAlert(flow: EmailFlow, templates: EmailTemplate[]) {
  const templateById = new Map(
    templates.map((template) => [template.id, template]),
  );
  const steps = Array.isArray(flow.steps) ? (flow.steps as FlowListStep[]) : [];

  return steps.some((step) => {
    if (step?.type !== "email") return false;
    if (step.step_status === "disabled") return true;
    if (!step.template_id) return true;
    const template = templateById.get(step.template_id);
    return !template || !template.is_active;
  });
}

function flowTags(flow: EmailFlow) {
  return Array.isArray(flow.tags)
    ? flow.tags.filter(
        (tag): tag is string => typeof tag === "string" && tag.length > 0,
      )
    : [];
}

function flowHasAbTest(flow: EmailFlow) {
  const steps = Array.isArray(flow.steps) ? (flow.steps as FlowListStep[]) : [];
  return steps.some((step) => step?.type === "email" && step.ab_test_enabled);
}

export default function FlowsPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const router = useRouter();
  const compatibility = useMessagingCompatibility();
  const flows = useEmailFlows();
  const runs = useEmailFlowRuns();
  const templates = useEmailTemplates();
  const queryClient = useQueryClient();
  const duplicateFlow = useDuplicateResource<EmailFlow>(
    "email-flows",
    ["email-flows", "dashboard", "performance-summary"],
    "email_flow",
  );

  const statusOptions = [
    { value: "all" as const, label: t.allStatuses },
    { value: "active" as const, label: t.live },
    { value: "draft" as const, label: t.draft },
    { value: "paused" as const, label: t.disabled },
  ];

  const [alertOnly, setAlertOnly] = useState(false);
  const [rangeDays, setRangeDays] = useState<(typeof rangeOptions)[number]>(30);
  const [search, setSearch] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [testFlowId, setTestFlowId] = useState<string>("");
  const [testEmail, setTestEmail] = useState("");
  const [performanceFlow, setPerformanceFlow] = useState<EmailFlow | null>(
    null,
  );
  const performance = usePerformanceSummary(rangeDays);

  const performanceByFlow = useMemo(() => {
    const map = new Map<string, PerformanceRow>();
    for (const row of performance.data?.flows ?? []) map.set(row.id, row);
    return map;
  }, [performance.data]);

  const currency = performance.data?.currency ?? "NZD";
  const flowDetailAnalytics = useQuery({
    enabled: Boolean(performanceFlow?.id),
    queryFn: () =>
      adminFetch<FlowAnalytics>(`email-flows/${performanceFlow!.id}/analytics`),
    queryKey: ["messaging", "email-flows", performanceFlow?.id, "analytics"],
  });
  const flowRecipients = useFlowDeliveryHistory(performanceFlow?.id, {
    limit: 100,
  });
  const performanceFlowStats = performanceFlow
    ? performanceByFlow.get(performanceFlow.id)
    : undefined;
  const flowStepTotals = useMemo(() => {
    const steps = flowDetailAnalytics.data?.step_metrics ?? {};
    return Object.values(steps).reduce(
      (acc, step) => {
        acc.sent += step.sent ?? 0;
        acc.opened += step.opened ?? 0;
        acc.clicked += step.clicked ?? 0;
        acc.delivered += step.delivered ?? 0;
        return acc;
      },
      { clicked: 0, delivered: 0, opened: 0, sent: 0 },
    );
  }, [flowDetailAnalytics.data]);

  const flowNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const flow of flows.data ?? []) {
      map.set(flow.id, flow.name);
    }
    return map;
  }, [flows.data]);

  const flowAlerts = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const flow of flows.data ?? []) {
      map.set(flow.id, flowEmailAlert(flow, templates.data ?? []));
    }
    return map;
  }, [flows.data, templates.data]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    for (const flow of flows.data ?? []) {
      for (const tag of flowTags(flow)) tags.add(tag);
    }
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
  }, [flows.data]);

  const filteredFlows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (flows.data ?? []).filter((flow) => {
      if (query && !flow.name.toLowerCase().includes(query)) return false;
      if (statusFilter !== "all" && flow.status !== statusFilter) return false;
      if (alertOnly && !flowAlerts.get(flow.id)) return false;
      if (
        selectedTags.length > 0 &&
        !selectedTags.some((tag) => flowTags(flow).includes(tag))
      )
        return false;
      return true;
    });
  }, [alertOnly, flowAlerts, flows.data, search, selectedTags, statusFilter]);

  const recentRuns = (runs.data ?? []).slice(0, 10);

  const testTrigger = useMutation({
    mutationFn: (input: { email: string; flow_id: string }) =>
      adminFetch("email-flows/test-trigger", jsonBody(input)),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["messaging", "email-flow-runs"],
      }),
  });
  const installRecipes = useMutation({
    mutationFn: () =>
      adminFetch<{
        installation: {
          created_flow_ids: string[];
          created_template_ids: string[];
          retained_legacy_active_flow_ids: string[];
          retired_flow_ids: string[];
          updated_flow_ids: string[];
        };
      }>("v2/flow-recipes/install", jsonBody({})),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messaging", "dashboard"] }),
        queryClient.invalidateQueries({
          queryKey: ["messaging", "email-flows"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["messaging", "email-templates"],
        }),
      ]);
    },
  });

  async function runTest() {
    if (!compatibility.canEdit) return;
    try {
      await testTrigger.mutateAsync({ email: testEmail, flow_id: testFlowId });
      toast.success(t.testQueued);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.testFailed);
    }
  }

  async function installStarterFlows() {
    if (!compatibility.canEdit || installRecipes.isPending) return;
    if (!window.confirm(t.installConfirm)) {
      return;
    }

    try {
      const result = await installRecipes.mutateAsync();
      const created = result.installation.created_flow_ids.length;
      const retired = result.installation.retired_flow_ids.length;
      const updated = result.installation.updated_flow_ids.length;
      toast.success(
        created > 0
          ? t.startersCreated(created)
          : retired > 0
            ? t.legacyRetired(retired)
            : updated > 0
              ? t.startersUpdated(updated)
              : t.alreadyInstalled,
      );
      if (result.installation.retained_legacy_active_flow_ids.length > 0) {
        toast.warning(t.legacyRetained);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.installFailed);
    }
  }

  async function duplicate(flowId: string) {
    if (!compatibility.canEdit || duplicateFlow.isPending) return;
    try {
      await duplicateFlow.mutateAsync(flowId);
      toast.success(t.duplicated);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.duplicateFailed);
    }
  }

  function toggleTag(tag: string) {
    setSelectedTags((current) =>
      current.includes(tag)
        ? current.filter((item) => item !== tag)
        : [...current, tag],
    );
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <div className="flex items-center gap-2">
            <Button
              disabled={!compatibility.canEdit}
              onClick={() => router.push("/messaging/flows/new")}
            >
              <Plus className="size-4" />
              {t.newFlow}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={t.moreActions}
                  size="icon"
                  variant="outline"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={!compatibility.canEdit || installRecipes.isPending}
                  onSelect={() => void installStarterFlows()}
                >
                  <WandSparkles className="size-4" />
                  {t.installStarter}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      {flows.error ? (
        <ErrorState error={flows.error} onRetry={() => void flows.refetch()} />
      ) : null}

      <Tabs defaultValue="definitions" className="gap-4">
        <TabsList>
          <TabsTrigger value="definitions">{t.definitions}</TabsTrigger>
          <TabsTrigger value="operations">{t.operations}</TabsTrigger>
        </TabsList>

        <TabsContent value="definitions" className="grid gap-4">
          <Card className="gap-0 rounded-lg py-0">
            <CardHeader className="border-b py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder={t.searchFlows}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as StatusFilter)
                  }
                >
                  <SelectTrigger className="w-full sm:w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                      {t.lastDays(days)}
                    </Button>
                  ))}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button className="sm:ml-auto" variant="outline">
                      <ListFilter className="size-4" />
                      {t.filters}
                      {selectedTags.length + (alertOnly ? 1 : 0) > 0 ? (
                        <Badge className="ml-1" variant="secondary">
                          {selectedTags.length + (alertOnly ? 1 : 0)}
                        </Badge>
                      ) : null}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuLabel>{t.flowHealth}</DropdownMenuLabel>
                    <DropdownMenuCheckboxItem
                      checked={alertOnly}
                      onCheckedChange={setAlertOnly}
                    >
                      <TriangleAlert className="size-4" />
                      {t.senderAlertsOnly}
                    </DropdownMenuCheckboxItem>
                    {allTags.length > 0 ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="flex items-center gap-2">
                          <Tags className="size-4" />
                          {t.tags}
                        </DropdownMenuLabel>
                        {allTags.map((tag) => (
                          <DropdownMenuCheckboxItem
                            checked={selectedTags.includes(tag)}
                            key={tag}
                            onCheckedChange={() => toggleTag(tag)}
                          >
                            {tag}
                          </DropdownMenuCheckboxItem>
                        ))}
                      </>
                    ) : null}
                    {selectedTags.length > 0 || alertOnly ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => {
                            setSelectedTags([]);
                            setAlertOnly(false);
                          }}
                        >
                          {t.clearFilters}
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </CardHeader>
            <CardContent className="px-0">
              {flows.isPending ? (
                <LoadingState label={t.loadingFlows} />
              ) : flows.error ? null : (flows.data ?? []).length > 0 ? (
                filteredFlows.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t.name}</TableHead>
                        <TableHead>{t.status}</TableHead>
                        <TableHead className="text-right">{t.sent}</TableHead>
                        <TableHead className="text-right">
                          {t.openRate}
                        </TableHead>
                        <TableHead className="text-right">
                          {t.clickRate}
                        </TableHead>
                        <TableHead className="text-right">
                          {t.revenue}
                        </TableHead>
                        <TableHead className="text-right">
                          {t.revenuePerRecipient}
                        </TableHead>
                        <TableHead className="text-right">{t.steps}</TableHead>
                        <TableHead>{t.updated}</TableHead>
                        <TableHead className="w-0" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredFlows.map((flow) => {
                        const stepCount = Array.isArray(flow.steps)
                          ? flow.steps.length
                          : 0;
                        const hasAlert = flowAlerts.get(flow.id) ?? false;
                        const hasAbTest = flowHasAbTest(flow);
                        const statusTone = flowStatusTone(flow.status);
                        const tags = flowTags(flow);
                        const stats = performanceByFlow.get(flow.id);

                        return (
                          <TableRow
                            key={flow.id}
                            className="cursor-pointer"
                            onClick={() =>
                              router.push(`/messaging/flows/${flow.id}`)
                            }
                          >
                            <TableCell>
                              <div className="grid gap-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium">
                                    {flow.name}
                                  </span>
                                  {hasAlert ? (
                                    <Badge
                                      variant="outline"
                                      className="gap-1 border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
                                    >
                                      <TriangleAlert className="size-3" />
                                      {t.senderAlert}
                                    </Badge>
                                  ) : null}
                                  {hasAbTest ? (
                                    <Badge
                                      variant="outline"
                                      className="border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300"
                                    >
                                      A/B
                                    </Badge>
                                  ) : null}
                                </div>
                                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="size-3" />
                                    {triggerLabel(flow.trigger_event)}
                                  </span>
                                  {tags.length > 0 ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Tags className="size-3" />
                                      {tags.join(", ")}
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <StatusBadge
                                value={statusTone.tone}
                                label={flowStatusLabel(flow.status, t)}
                                dotClassName={statusTone.dot}
                              />
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {performance.isPending
                                ? "…"
                                : (stats?.sent ?? 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right">
                              <MetricStack
                                loading={performance.isPending}
                                primary={formatRate(stats?.open_rate ?? 0)}
                                secondary={t.recipients(stats?.opened ?? 0)}
                              />
                            </TableCell>
                            <TableCell className="text-right">
                              <MetricStack
                                loading={performance.isPending}
                                primary={formatRate(stats?.click_rate ?? 0)}
                                secondary={t.recipients(stats?.clicked ?? 0)}
                              />
                            </TableCell>
                            <TableCell className="text-right">
                              <MetricStack
                                loading={performance.isPending}
                                primary={formatMoney(
                                  stats?.attributed_revenue ?? 0,
                                  currency,
                                  locale,
                                )}
                                secondary={t.recipients(
                                  stats?.attributed_orders ?? 0,
                                )}
                              />
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {performance.isPending
                                ? "…"
                                : formatMoney(
                                    stats?.revenue_per_recipient ?? 0,
                                    currency,
                                    locale,
                                  )}
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground">
                              {stepCount}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {flow.updated_at
                                ? format(
                                    new Date(flow.updated_at),
                                    "MMM d, yyyy",
                                  )
                                : "-"}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setPerformanceFlow(flow);
                                  }}
                                >
                                  <BarChart3 className="size-4" />
                                  {t.performance}
                                </Button>
                                <Button
                                  disabled={
                                    !compatibility.canEdit ||
                                    duplicateFlow.isPending
                                  }
                                  size="icon"
                                  variant="ghost"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void duplicate(flow.id);
                                  }}
                                >
                                  <Copy className="size-4" />
                                  <span className="sr-only">{t.duplicate}</span>
                                </Button>
                                <ChevronRight className="size-4 text-muted-foreground" />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState message={t.noMatch} />
                )
              ) : (
                <EmptyState message={t.noFlows} />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="operations">
          <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Card className="rounded-lg">
              <CardHeader>
                <CardTitle>{t.recentRuns}</CardTitle>
              </CardHeader>
              <CardContent>
                {runs.isPending ? (
                  <LoadingState label={t.loadingRuns} />
                ) : runs.error ? (
                  <ErrorState
                    error={runs.error}
                    onRetry={() => void runs.refetch()}
                  />
                ) : recentRuns.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t.flow}</TableHead>
                        <TableHead>{t.subscriber}</TableHead>
                        <TableHead>{t.status}</TableHead>
                        <TableHead>{t.started}</TableHead>
                        <TableHead>{t.context}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {recentRuns.map((run) => (
                        <TableRow key={run.id}>
                          <TableCell>
                            {flowNames.get(run.flow_id) ?? run.flow_id}
                          </TableCell>
                          <TableCell>{run.subscriber_email}</TableCell>
                          <TableCell>
                            <StatusBadge value={run.status} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {format(new Date(run.started_at), "MMM d, HH:mm")}
                          </TableCell>
                          <TableCell className="min-w-80">
                            <JsonBlock value={run.context} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState message={t.noRuns} />
                )}
              </CardContent>
            </Card>

            <Card className="rounded-lg">
              <CardHeader>
                <CardTitle>{t.testAFlow}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <Select value={testFlowId} onValueChange={setTestFlowId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.selectAFlow} />
                  </SelectTrigger>
                  <SelectContent>
                    {(flows.data ?? []).map((flow) => (
                      <SelectItem key={flow.id} value={flow.id}>
                        {flow.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  placeholder="test@example.com"
                  value={testEmail}
                  onChange={(event) => setTestEmail(event.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    !compatibility.canEdit ||
                    !testEmail ||
                    !testFlowId ||
                    testTrigger.isPending
                  }
                  onClick={runTest}
                >
                  <Play className="size-4" />
                  {t.sendTestTrigger}
                </Button>
              </CardContent>
            </Card>
          </section>
        </TabsContent>
      </Tabs>

      <Sheet
        onOpenChange={(open) => {
          if (!open) setPerformanceFlow(null);
        }}
        open={Boolean(performanceFlow)}
      >
        <SheetContent
          className="w-full gap-0 overflow-y-auto sm:max-w-2xl"
          side="right"
        >
          <SheetHeader className="border-b pr-12">
            <SheetTitle>{t.performanceDetail}</SheetTitle>
            <SheetDescription>
              {performanceFlow
                ? `${performanceFlow.name} · ${t.performanceHint}`
                : t.performanceHint}
            </SheetDescription>
          </SheetHeader>
          <div className="grid gap-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {triggerLabel(performanceFlow?.trigger_event ?? "")}
              </p>
              {performanceFlow ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    router.push(`/messaging/flows/${performanceFlow.id}`)
                  }
                >
                  {t.openEditor}
                  <ChevronRight className="size-4" />
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.sent}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending || flowDetailAnalytics.isPending
                    ? "…"
                    : (
                        performanceFlowStats?.sent ?? flowStepTotals.sent
                      ).toLocaleString()}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.openRate}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatRate(performanceFlowStats?.open_rate ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.recipients(
                    performanceFlowStats?.opened ?? flowStepTotals.opened,
                  )}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.clickRate}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatRate(performanceFlowStats?.click_rate ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.recipients(
                    performanceFlowStats?.clicked ?? flowStepTotals.clicked,
                  )}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.revenue}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatMoney(
                        performanceFlowStats?.attributed_revenue ??
                          flowDetailAnalytics.data?.attributed_revenue ??
                          0,
                        currency,
                        locale,
                      )}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium">{t.recipientHistory}</p>
              {flowRecipients.isPending ? (
                <LoadingState label={t.loadingFlows} />
              ) : flowRecipients.error ? (
                <ErrorState error={flowRecipients.error} />
              ) : (flowRecipients.data?.recipients.length ?? 0) === 0 ? (
                <EmptyState message={t.noRecipientHistory} />
              ) : (
                <div className="max-h-[60vh] overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t.subscriber}</TableHead>
                        <TableHead>{t.status}</TableHead>
                        <TableHead>{t.sent}</TableHead>
                        <TableHead>{t.openedAt}</TableHead>
                        <TableHead>{t.clickedAt}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {flowRecipients.data?.recipients.map((row) => (
                        <TableRow
                          key={`${row.subscriber_email}:${row.delivery_key ?? row.sent_at}`}
                        >
                          <TableCell className="max-w-[14rem] truncate text-xs">
                            {row.subscriber_email}
                          </TableCell>
                          <TableCell className="text-xs capitalize">
                            {row.status}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {row.sent_at
                              ? format(new Date(row.sent_at), "MMM d, HH:mm")
                              : "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {row.opened_at
                              ? format(new Date(row.opened_at), "MMM d, HH:mm")
                              : "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {row.clicked_at
                              ? format(new Date(row.clicked_at), "MMM d, HH:mm")
                              : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function MetricStack({
  loading,
  primary,
  secondary,
}: {
  loading?: boolean;
  primary: string;
  secondary: string;
}) {
  if (loading) {
    return <span className="text-muted-foreground">…</span>;
  }
  return (
    <div className="grid justify-items-end gap-0.5">
      <span className="font-medium tabular-nums">{primary}</span>
      <span className="text-xs text-muted-foreground">{secondary}</span>
    </div>
  );
}

function formatRate(value: number) {
  return `${value.toLocaleString(undefined, {
    maximumFractionDigits: 1,
    minimumFractionDigits: value > 0 && value < 10 ? 1 : 0,
  })}%`;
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
