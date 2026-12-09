"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import {
  BarChart3,
  CalendarClock,
  Copy,
  DollarSign,
  Eye,
  FlaskConical,
  Megaphone,
  MousePointerClick,
  Plus,
  Send,
  Tags,
  Users,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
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
import { Checkbox } from "../../../../components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../../components/ui/dialog";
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
import { adminFetch, jsonBody, MessagingAdminError } from "../../admin-api";
import type {
  CampaignAudienceFilter,
  EmailCampaign,
  PerformanceRow,
} from "../../admin-types";
import { useMessagingCompatibility } from "../../contract";
import { useStoreScope } from "../../store-scope";
import {
  useAdminCreate,
  useCampaignAnalytics,
  useCampaignDeliveryHistory,
  useDuplicateResource,
  useEmailCampaigns,
  useEmailLists,
  useEmailSegments,
  useEmailTemplates,
  usePerformanceSummary,
  useSubscriberTags,
} from "../../use-admin";
import { Switch } from "../../../../components/ui/switch";
import { Label } from "../../../../components/ui/label";
import { useDocumentLocale, type UiLocale } from "../../use-document-locale";

const rangeOptions = [7, 30, 90] as const;

interface CampaignSendPreview {
  store_id: string;
  store_name: string;
  recipient_count: number;
  audience_error: string | null;
  daily_cap: number;
  cap_remaining: number;
  sent_24h: number;
  store_paused: boolean;
  global_paused: boolean;
  delivery_enabled: boolean;
}

/** Large sends require typing the recipient count, not just a checkbox. */
const TYPED_CONFIRM_THRESHOLD = 500;
function needsTypedConfirmation(count: number) {
  return count >= TYPED_CONFIRM_THRESHOLD;
}

const copy = {
  zh: {
    title: "群发活动",
    description: "撰写、排期、发送并查看一次性营销活动。",
    compose: "撰写",
    createCampaign: "新建活动",
    composeHint: "选择模板与受众，保存为草稿后再审核发送。",
    close: "关闭",
    campaignName: "活动名称",
    subject: "主题",
    template: "模板",
    chooseTemplate: "选择模板",
    publishTemplateFirst: "请先发布此模板，活动才能进入发送队列。",
    scheduleOptional: "排期（可选）",
    scheduleHint: (tz: string) => `按 ${tz} 输入。通过审核前活动保持为草稿。`,
    audience: "受众",
    allSubscribers: "全部订阅者",
    byTag: "按标签",
    segments: "分群",
    lists: "列表",
    include: "包含",
    exclude: "排除",
    includeAny: "包含任一",
    noSubscriberTags: "暂无订阅者标签。",
    createSegmentFirst: "请先创建一个分群。",
    createListFirst: "请先创建一个列表。",
    includedLists: (n: number) => `包含 ${n} 个列表`,
    excludedLists: (n: number) => `排除 ${n} 个列表`,
    estimatingAudience: "正在估算受众…",
    audienceEstimateUnavailable: "无法获取受众估算。审核加载完成前将无法发送。",
    estimatedEligible: (count: number) => `预计 ${count} 位符合条件的订阅者`,
    saveDraft: "保存草稿",
    campaigns: "活动列表",
    loadingCampaigns: "加载活动",
    name: "活动",
    status: "状态",
    sendDate: "发送时间",
    sent: "发送",
    openRate: "打开率",
    clickRate: "点击率",
    placedOrder: "下单收入",
    revenuePerRecipient: "每收件人收入",
    rangeAria: "表现统计日期范围",
    lastDays: (days: number) => `近 ${days} 天`,
    metricCount: (n: number) => `${n.toLocaleString()} 人`,
    schedule: "排期",
    actions: "操作",
    unscheduled: "未排期",
    test: "测试",
    history: "表现",
    recipientHistory: "收件历史",
    recipientHistoryHint: "发送量、打开/点击，以及发给谁、是否打开。",
    noRecipientHistory: "尚无收件记录。",
    performanceDetail: "活动表现",
    subscriber: "订阅者",
    openedAt: "打开时间",
    clickedAt: "点击时间",
    reviewSchedule: "审核排期",
    reviewRetry: "审核重试",
    reviewSend: "审核发送",
    cancelSchedule: "取消排期",
    noCampaigns: "暂无活动。",
    reviewScheduledTitle: "审核已排期活动",
    reviewSendTitle: "审核活动发送",
    reviewDescription:
      "这将把已发布模板、受众定义、主题和排期冻结为不可变的发送版本。",
    published: "已发布",
    notPublished: "未发布",
    recipients: "收件人",
    sendAsSoonAsQueued: "进入队列后立即发送",
    acknowledgement:
      "我已核对主题、已发布模板、受众、排除项、收件人估算和发送时间。",
    cancel: "取消",
    confirmSchedule: "确认排期",
    queueSend: "加入发送队列",
    sendTest: "发送测试",
    campaignTest: "活动测试",
    testEmail: "测试邮箱",
    campaignCreated: "活动已创建",
    campaignCreateFailed: "创建活动失败",
    audienceEstimateFailed: "受众估算失败",
    sendingStore: "发送店铺",
    typeToConfirm: (n: number) => `请输入收件人数 ${n} 以确认发送`,
    capWarning: (remaining: number, cap: number) =>
      `超过该店铺 24 小时发送上限的剩余额度（${remaining}/${cap}），超出部分会延后到额度释放后再发。`,
    pausedWarning: "该店铺当前已暂停发送：活动会进入队列，但在恢复前不会发出。",
    deliveryOffWarning: "该店铺未启用投递，活动不会发出。",
    campaignScheduled: "活动已排期",
    campaignQueued: "活动已加入队列",
    queueFailed: "加入队列失败",
    testDryRun: "活动测试已按试运行渲染",
    testSent: "活动测试已发送",
    testSendFailed: "测试发送失败",
    cancelConfirm: "取消此排期并将活动退回草稿？它将不会被发送。",
    scheduleCancelled: "活动排期已取消",
    cancelFailed: "取消失败",
    allSubscribersLabel: "全部订阅者",
    audienceMissingLabel: "受众未设置（发送会被拒绝，请重建）",
    includeTags: (tags: string) => `包含 ${tags}`,
    excludeTags: (tags: string) => `排除 ${tags}`,
    includedSegments: (count: number) => `已包含 ${count} 个分群`,
    excludedSegments: (count: number) => `已排除 ${count} 个分群`,
    sentFailed: (sent: number, recipients: number, failed: number) =>
      `${sent}/${recipients} 已发送，${failed} 失败`,
    performanceBanner: "活动表现",
    enableUtm: "启用 UTM 追踪",
    utmSource: "utm_source",
    utmMedium: "utm_medium",
    utmCampaign: "utm_campaign",
    duplicate: "复制",
    duplicated: "活动已复制为草稿",
    duplicateFailed: "复制活动失败",
  },
  en: {
    title: "Campaigns",
    description:
      "Compose, schedule, send, and inspect one-off marketing campaigns.",
    compose: "Compose",
    createCampaign: "Create campaign",
    composeHint:
      "Pick a template and audience, save as draft, then review to send.",
    close: "Close",
    campaignName: "Campaign name",
    subject: "Subject",
    template: "Template",
    chooseTemplate: "Choose template",
    publishTemplateFirst:
      "Publish this template before the campaign can be queued.",
    scheduleOptional: "Schedule (optional)",
    scheduleHint: (tz: string) =>
      `Entered in ${tz}. The campaign remains a draft until it passes review.`,
    audience: "Audience",
    allSubscribers: "All subscribers",
    byTag: "By tag",
    segments: "Segments",
    lists: "Lists",
    include: "Include",
    exclude: "Exclude",
    includeAny: "Include any",
    noSubscriberTags: "No subscriber tags yet.",
    createSegmentFirst: "Create a segment first.",
    createListFirst: "Create a list first.",
    includedLists: (n: number) => `Include ${n} list(s)`,
    excludedLists: (n: number) => `Exclude ${n} list(s)`,
    estimatingAudience: "Estimating audience…",
    audienceEstimateUnavailable:
      "Audience estimate unavailable. Sending will remain blocked until review can load it.",
    estimatedEligible: (count: number) =>
      `Estimated ${count} eligible subscribers`,
    saveDraft: "Save draft",
    campaigns: "Campaigns",
    loadingCampaigns: "Loading campaigns",
    name: "Campaign",
    status: "Status",
    sendDate: "Send date",
    sent: "Sent",
    openRate: "Open rate",
    clickRate: "Click rate",
    placedOrder: "Placed Order",
    revenuePerRecipient: "Revenue / recipient",
    rangeAria: "Performance date range",
    lastDays: (days: number) => `Last ${days} days`,
    metricCount: (n: number) =>
      `${n.toLocaleString()} recipient${n === 1 ? "" : "s"}`,
    schedule: "Schedule",
    actions: "Actions",
    unscheduled: "Unscheduled",
    test: "Test",
    history: "Performance",
    recipientHistory: "Recipient history",
    recipientHistoryHint:
      "Sent volume, opens/clicks, and who was sent to — opened or not.",
    noRecipientHistory: "No recipient history yet.",
    performanceDetail: "Campaign performance",
    subscriber: "Subscriber",
    openedAt: "Opened",
    clickedAt: "Clicked",
    reviewSchedule: "Review schedule",
    reviewRetry: "Review retry",
    reviewSend: "Review send",
    cancelSchedule: "Cancel schedule",
    noCampaigns: "No campaigns yet.",
    reviewScheduledTitle: "Review scheduled campaign",
    reviewSendTitle: "Review campaign send",
    reviewDescription:
      "This freezes the published template, audience definition, subject, and schedule into an immutable send revision.",
    published: "published",
    notPublished: "not published",
    recipients: "Recipients",
    sendAsSoonAsQueued: "Send as soon as it is queued",
    acknowledgement:
      "I verified the subject, published template, audience, exclusions, recipient estimate, and send time.",
    cancel: "Cancel",
    confirmSchedule: "Confirm schedule",
    queueSend: "Queue send",
    sendTest: "Send test",
    campaignTest: "Campaign test",
    testEmail: "Test email",
    campaignCreated: "Campaign created",
    campaignCreateFailed: "Campaign create failed",
    audienceEstimateFailed: "Audience estimate failed",
    sendingStore: "Sending store",
    typeToConfirm: (n: number) => `Type the recipient count ${n} to confirm`,
    capWarning: (remaining: number, cap: number) =>
      `This exceeds the store's remaining 24h send cap (${remaining}/${cap}). The rest will be delayed until the cap frees up.`,
    pausedWarning:
      "Sending is paused for this store: the campaign will queue but nothing goes out until you resume.",
    deliveryOffWarning:
      "Delivery is off for this store, so this campaign will not send.",
    campaignScheduled: "Campaign scheduled",
    campaignQueued: "Campaign queued",
    queueFailed: "Queue failed",
    testDryRun: "Campaign test rendered as dry run",
    testSent: "Campaign test sent",
    testSendFailed: "Test send failed",
    cancelConfirm:
      "Cancel this schedule and return the campaign to draft? It will not be sent.",
    scheduleCancelled: "Campaign schedule cancelled",
    cancelFailed: "Cancel failed",
    allSubscribersLabel: "All subscribers",
    audienceMissingLabel: "No audience set (send will be refused; recreate)",
    includeTags: (tags: string) => `Include ${tags}`,
    excludeTags: (tags: string) => `Exclude ${tags}`,
    includedSegments: (count: number) => `${count} included segment(s)`,
    excludedSegments: (count: number) => `${count} excluded segment(s)`,
    sentFailed: (sent: number, recipients: number, failed: number) =>
      `${sent}/${recipients} sent, ${failed} failed`,
    performanceBanner: "Campaign performance",
    enableUtm: "Enable UTM tracking",
    utmSource: "utm_source",
    utmMedium: "utm_medium",
    utmCampaign: "utm_campaign",
    duplicate: "Duplicate",
    duplicated: "Campaign duplicated as draft",
    duplicateFailed: "Could not duplicate campaign",
  },
} as const;

type CampaignCopy = (typeof copy)[UiLocale];

const campaignSchema = z.object({
  name: z.string().min(1, "Name is required"),
  scheduled_at: z
    .string()
    .refine(
      (value) => !value || new Date(value).getTime() > Date.now(),
      "Schedule must be in the future",
    )
    .optional(),
  subject: z.string().min(1, "Subject is required"),
  template_id: z.string().min(1, "Template is required"),
});

type CampaignForm = z.infer<typeof campaignSchema>;
type AudienceMode = "all" | "segments" | "tags" | "lists";

function buildAudienceFilter(
  mode: AudienceMode,
  includeTags: string[],
  excludeTags: string[],
  includeSegments: string[],
  excludeSegments: string[],
  includeLists: string[],
  excludeLists: string[],
): CampaignAudienceFilter | null {
  if (mode === "all") return { audience_mode: "all" };

  const filter: CampaignAudienceFilter = {};
  if (mode === "tags") {
    if (includeTags.length > 0) filter.tags = includeTags;
    if (excludeTags.length > 0) filter.exclude_tags = excludeTags;
  }
  if (mode === "segments") {
    if (includeSegments.length > 0) filter.segment_ids = includeSegments;
    if (excludeSegments.length > 0) {
      filter.exclude_segment_ids = excludeSegments;
    }
  }
  if (mode === "lists") {
    if (includeLists.length > 0) filter.list_ids = includeLists;
    if (excludeLists.length > 0) filter.exclude_list_ids = excludeLists;
  }
  return Object.keys(filter).length > 0 ? filter : null;
}

function tagList(
  filter: CampaignAudienceFilter | null | undefined,
  t: CampaignCopy,
) {
  const include = filter?.tags ?? [];
  const exclude = filter?.exclude_tags ?? [];
  const includeSegments = filter?.segment_ids ?? [];
  const excludeSegments = filter?.exclude_segment_ids ?? [];
  const includeLists = filter?.list_ids ?? [];
  const excludeLists = filter?.exclude_list_ids ?? [];
  if (
    include.length === 0 &&
    exclude.length === 0 &&
    includeSegments.length === 0 &&
    excludeSegments.length === 0 &&
    includeLists.length === 0 &&
    excludeLists.length === 0
  )
    return filter?.audience_mode === "all"
      ? t.allSubscribersLabel
      : t.audienceMissingLabel;
  const parts = [];
  if (include.length > 0) parts.push(t.includeTags(include.join(", ")));
  if (exclude.length > 0) parts.push(t.excludeTags(exclude.join(", ")));
  if (includeSegments.length > 0)
    parts.push(t.includedSegments(includeSegments.length));
  if (excludeSegments.length > 0)
    parts.push(t.excludedSegments(excludeSegments.length));
  if (includeLists.length > 0) parts.push(t.includedLists(includeLists.length));
  if (excludeLists.length > 0) parts.push(t.excludedLists(excludeLists.length));
  return parts.join("; ");
}

export default function CampaignsPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const compatibility = useMessagingCompatibility();
  const { storeId } = useStoreScope();
  const campaigns = useEmailCampaigns();
  const templates = useEmailTemplates();
  const tags = useSubscriberTags();
  const segments = useEmailSegments();
  const lists = useEmailLists();
  const queryClient = useQueryClient();
  const createCampaign = useAdminCreate<Record<string, unknown>>(
    "email-campaigns",
    ["email-campaigns", "dashboard"],
  );
  const duplicateCampaign = useDuplicateResource<EmailCampaign>(
    "email-campaigns",
    ["email-campaigns", "dashboard", "performance-summary"],
    "email_campaign",
  );

  const [rangeDays, setRangeDays] = useState<(typeof rangeOptions)[number]>(30);
  const performance = usePerformanceSummary(rangeDays);
  const performanceByCampaign = useMemo(() => {
    const map = new Map<string, PerformanceRow>();
    for (const row of performance.data?.campaigns ?? []) map.set(row.id, row);
    return map;
  }, [performance.data]);
  const currency = performance.data?.currency ?? "NZD";
  const bannerTotals = useMemo(() => {
    const rows = performance.data?.campaigns ?? [];
    return rows.reduce(
      (acc, row) => {
        acc.sent += row.sent;
        acc.opened += row.opened;
        acc.clicked += row.clicked;
        acc.revenue += row.attributed_revenue;
        acc.orders += row.attributed_orders;
        return acc;
      },
      { clicked: 0, opened: 0, orders: 0, revenue: 0, sent: 0 },
    );
  }, [performance.data]);

  const [enableUtm, setEnableUtm] = useState(true);
  const [utmSource, setUtmSource] = useState("campaign");
  const [utmMedium, setUtmMedium] = useState("email");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("all");
  const [includeTags, setIncludeTags] = useState<string[]>([]);
  const [excludeTags, setExcludeTags] = useState<string[]>([]);
  const [includeSegments, setIncludeSegments] = useState<string[]>([]);
  const [excludeSegments, setExcludeSegments] = useState<string[]>([]);
  const [includeLists, setIncludeLists] = useState<string[]>([]);
  const [excludeLists, setExcludeLists] = useState<string[]>([]);
  const [reviewCampaign, setReviewCampaign] = useState<EmailCampaign | null>(
    null,
  );
  const [reviewEstimate, setReviewEstimate] = useState<number | null>(null);
  const [reviewPreview, setReviewPreview] =
    useState<CampaignSendPreview | null>(null);
  const [reviewTypedCount, setReviewTypedCount] = useState("");
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
  const [testCampaign, setTestCampaign] = useState<EmailCampaign | null>(null);
  const [testEmail, setTestEmail] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [historyCampaign, setHistoryCampaign] = useState<EmailCampaign | null>(
    null,
  );
  const historyAnalytics = useCampaignAnalytics(historyCampaign?.id);
  const historyRecipients = useCampaignDeliveryHistory(historyCampaign?.id, {
    limit: 100,
  });

  const sendCampaign = useMutation({
    mutationFn: (input: { id: string; storeId: string; count: number }) =>
      adminFetch(
        `email-campaigns/${input.id}/send`,
        jsonBody({
          confirm_recipient_count: input.count,
          confirm_store_id: input.storeId,
        }),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["messaging", "email-campaigns"],
      }),
  });
  const cancelCampaign = useMutation({
    mutationFn: (id: string) =>
      adminFetch(`email-campaigns/${id}/cancel`, jsonBody({})),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["messaging", "email-campaigns"],
      }),
  });
  const sendTest = useMutation({
    mutationFn: (input: { campaignId: string; email: string }) =>
      adminFetch<{ dry_run?: boolean; message?: string }>(
        `email-campaigns/${input.campaignId}/send-test`,
        jsonBody({ email: input.email, request_id: crypto.randomUUID() }),
      ),
  });

  const form = useForm<CampaignForm>({
    defaultValues: {
      name: "",
      scheduled_at: "",
      subject: "",
      template_id: "",
    },
    resolver: zodResolver(campaignSchema),
  });
  const selectedTemplateId = useWatch({
    control: form.control,
    name: "template_id",
  });
  const selectedTemplate = useMemo(
    () =>
      (templates.data ?? []).find(
        (template) => template.id === selectedTemplateId,
      ),
    [selectedTemplateId, templates.data],
  );

  const audienceFilter = useMemo(
    () =>
      buildAudienceFilter(
        audienceMode,
        includeTags,
        excludeTags,
        includeSegments,
        excludeSegments,
        includeLists,
        excludeLists,
      ),
    [
      audienceMode,
      excludeLists,
      excludeSegments,
      excludeTags,
      includeLists,
      includeSegments,
      includeTags,
    ],
  );
  const audienceKey = JSON.stringify(audienceFilter ?? {});
  const audienceEstimate = useQuery({
    queryFn: () =>
      adminFetch<{ count: number }>(
        "email-campaigns/preview-audience",
        jsonBody({ filter: audienceFilter, store_id: storeId ?? undefined }),
      ),
    queryKey: [
      "messaging",
      "email-campaigns",
      "preview-audience",
      storeId,
      audienceKey,
    ],
  });

  async function onSubmit(values: CampaignForm) {
    try {
      await createCampaign.mutateAsync({
        context: {
          utm: {
            enable_utm: enableUtm,
            utm_campaign: utmCampaign || values.name,
            utm_medium: utmMedium || "email",
            utm_source: utmSource || "campaign",
          },
        },
        name: values.name,
        scheduled_at: values.scheduled_at
          ? new Date(values.scheduled_at).toISOString()
          : null,
        status: "draft",
        subject: values.subject,
        subscriber_filter: audienceFilter,
        template_id: values.template_id,
      });
      form.reset({ name: "", scheduled_at: "", subject: "", template_id: "" });
      setAudienceMode("all");
      setIncludeTags([]);
      setExcludeTags([]);
      setIncludeSegments([]);
      setExcludeSegments([]);
      setIncludeLists([]);
      setExcludeLists([]);
      setEnableUtm(true);
      setUtmSource("campaign");
      setUtmMedium("email");
      setUtmCampaign("");
      setComposeOpen(false);
      toast.success(t.campaignCreated);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.campaignCreateFailed,
      );
    }
  }

  async function duplicate(campaignId: string) {
    if (!compatibility.canEdit || duplicateCampaign.isPending) return;
    try {
      await duplicateCampaign.mutateAsync(campaignId);
      toast.success(t.duplicated);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.duplicateFailed);
    }
  }

  async function loadReviewPreview(campaignId: string) {
    const preview = await adminFetch<CampaignSendPreview>(
      `email-campaigns/${campaignId}/send-preview`,
    );
    setReviewPreview(preview);
    setReviewEstimate(preview.recipient_count);
    return preview;
  }

  async function openReview(campaign: EmailCampaign) {
    setReviewCampaign(campaign);
    setReviewEstimate(null);
    setReviewPreview(null);
    setReviewTypedCount("");
    setReviewAcknowledged(false);
    try {
      await loadReviewPreview(campaign.id);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.audienceEstimateFailed,
      );
    }
  }

  async function queueCampaign(id: string) {
    if (!reviewPreview) return;
    try {
      await sendCampaign.mutateAsync({
        count: reviewPreview.recipient_count,
        id,
        storeId: reviewPreview.store_id,
      });
      setReviewCampaign(null);
      setReviewPreview(null);
      setReviewTypedCount("");
      setReviewAcknowledged(false);
      toast.success(
        reviewCampaign?.scheduled_at &&
          new Date(reviewCampaign.scheduled_at).getTime() > Date.now()
          ? t.campaignScheduled
          : t.campaignQueued,
      );
    } catch (error) {
      if (error instanceof MessagingAdminError && error.status === 409) {
        setReviewTypedCount("");
        void loadReviewPreview(id).catch(() => undefined);
      }
      toast.error(error instanceof Error ? error.message : t.queueFailed);
    }
  }

  async function sendCampaignTest() {
    if (!testCampaign) return;
    try {
      const result = await sendTest.mutateAsync({
        campaignId: testCampaign.id,
        email: testEmail,
      });
      toast.success(result.dry_run ? t.testDryRun : t.testSent);
      setTestCampaign(null);
      setTestEmail("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.testSendFailed);
    }
  }

  async function cancel(id: string) {
    if (!window.confirm(t.cancelConfirm)) {
      return;
    }
    try {
      await cancelCampaign.mutateAsync(id);
      toast.success(t.scheduleCancelled);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.cancelFailed);
    }
  }

  const localTimeZone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
  const reviewedTemplate = reviewCampaign
    ? (templates.data ?? []).find(
        (template) => template.id === reviewCampaign.template_id,
      )
    : null;
  const reviewIsScheduled = Boolean(
    reviewCampaign?.scheduled_at &&
    new Date(reviewCampaign.scheduled_at).getTime() > Date.now(),
  );

  function toggleTag(tag: string, target: "include" | "exclude") {
    const setter = target === "include" ? setIncludeTags : setExcludeTags;
    const otherSetter = target === "include" ? setExcludeTags : setIncludeTags;
    setter((current) =>
      current.includes(tag)
        ? current.filter((item) => item !== tag)
        : [...current, tag],
    );
    otherSetter((current) => current.filter((item) => item !== tag));
  }

  function toggleSegment(id: string, target: "include" | "exclude") {
    const setter =
      target === "include" ? setIncludeSegments : setExcludeSegments;
    const otherSetter =
      target === "include" ? setExcludeSegments : setIncludeSegments;
    setter((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
    otherSetter((current) => current.filter((item) => item !== id));
  }

  function toggleList(id: string, target: "include" | "exclude") {
    const setter = target === "include" ? setIncludeLists : setExcludeLists;
    const otherSetter =
      target === "include" ? setExcludeLists : setIncludeLists;
    setter((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
    otherSetter((current) => current.filter((item) => item !== id));
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        actions={
          <Button
            disabled={!compatibility.canEdit}
            onClick={() => setComposeOpen(true)}
            type="button"
          >
            <Plus className="size-4" />
            {t.createCampaign}
          </Button>
        }
        description={t.description}
        title={t.title}
      />

      {campaigns.error ? (
        <ErrorState
          error={campaigns.error}
          onRetry={() => void campaigns.refetch()}
        />
      ) : null}

      <section className="grid gap-4">
        <Card className="rounded-lg">
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div className="grid gap-1">
              <CardTitle>{t.campaigns}</CardTitle>
              <p className="text-xs text-muted-foreground">
                {t.performanceBanner} · {t.lastDays(rangeDays)}
              </p>
            </div>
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
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-md border px-3 py-2">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Eye className="size-3" />
                  {t.openRate}
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatRate(
                        bannerTotals.sent > 0
                          ? (bannerTotals.opened / bannerTotals.sent) * 100
                          : 0,
                      )}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <MousePointerClick className="size-3" />
                  {t.clickRate}
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatRate(
                        bannerTotals.sent > 0
                          ? (bannerTotals.clicked / bannerTotals.sent) * 100
                          : 0,
                      )}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <DollarSign className="size-3" />
                  {t.placedOrder}
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatMoney(bannerTotals.revenue, currency, locale)}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">
                  {t.revenuePerRecipient}
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {performance.isPending
                    ? "…"
                    : formatMoney(
                        bannerTotals.sent > 0
                          ? bannerTotals.revenue / bannerTotals.sent
                          : 0,
                        currency,
                        locale,
                      )}
                </p>
              </div>
            </div>
            {campaigns.isPending ? (
              <LoadingState label={t.loadingCampaigns} />
            ) : campaigns.error ? null : (campaigns.data ?? []).length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.name}</TableHead>
                    <TableHead>{t.status}</TableHead>
                    <TableHead>{t.sendDate}</TableHead>
                    <TableHead className="text-right">{t.sent}</TableHead>
                    <TableHead className="text-right">{t.openRate}</TableHead>
                    <TableHead className="text-right">{t.clickRate}</TableHead>
                    <TableHead className="text-right">
                      {t.placedOrder}
                    </TableHead>
                    <TableHead className="text-right">
                      {t.revenuePerRecipient}
                    </TableHead>
                    <TableHead className="text-right">{t.actions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(campaigns.data ?? []).map((campaign) => {
                    const stats = performanceByCampaign.get(campaign.id);
                    return (
                      <TableRow key={campaign.id}>
                        <TableCell>
                          <div className="grid gap-1">
                            <span className="font-medium">{campaign.name}</span>
                            <span className="max-w-72 truncate text-xs text-muted-foreground">
                              {campaign.subject}
                            </span>
                            <span className="max-w-72 truncate text-xs text-muted-foreground">
                              {tagList(campaign.subscriber_filter, t)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="grid gap-1">
                            <StatusBadge value={campaign.status} />
                            {campaign.recipient_count > 0 ? (
                              <span className="text-xs text-muted-foreground">
                                {t.sentFailed(
                                  campaign.sent_count,
                                  campaign.recipient_count,
                                  campaign.failed_count,
                                )}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="size-3" />
                            {campaign.sent_at
                              ? format(
                                  new Date(campaign.sent_at),
                                  "MMM d, yyyy HH:mm",
                                )
                              : campaign.scheduled_at
                                ? format(
                                    new Date(campaign.scheduled_at),
                                    "MMM d, HH:mm",
                                  )
                                : t.unscheduled}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {performance.isPending
                            ? "…"
                            : (
                                stats?.sent ??
                                campaign.sent_count ??
                                0
                              ).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right">
                          <MetricStack
                            loading={performance.isPending}
                            primary={formatRate(stats?.open_rate ?? 0)}
                            secondary={t.metricCount(stats?.opened ?? 0)}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <MetricStack
                            loading={performance.isPending}
                            primary={formatRate(stats?.click_rate ?? 0)}
                            secondary={t.metricCount(stats?.clicked ?? 0)}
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
                            secondary={t.metricCount(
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
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              aria-label={t.history}
                              size="icon-sm"
                              title={t.history}
                              variant="ghost"
                              onClick={() => setHistoryCampaign(campaign)}
                            >
                              <BarChart3 className="size-4" />
                            </Button>
                            <Button
                              aria-label={t.duplicate}
                              disabled={
                                !compatibility.canEdit ||
                                duplicateCampaign.isPending
                              }
                              size="icon-sm"
                              title={t.duplicate}
                              variant="ghost"
                              onClick={() => void duplicate(campaign.id)}
                            >
                              <Copy className="size-4" />
                            </Button>
                            {["draft", "failed"].includes(campaign.status) ? (
                              <>
                                <Button
                                  disabled={!compatibility.canEdit}
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setTestCampaign(campaign)}
                                >
                                  <FlaskConical className="size-4" />
                                  {t.test}
                                </Button>
                                <Button
                                  disabled={!compatibility.canEdit}
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openReview(campaign)}
                                >
                                  <Send className="size-4" />
                                  {campaign.scheduled_at
                                    ? t.reviewSchedule
                                    : campaign.status === "failed"
                                      ? t.reviewRetry
                                      : t.reviewSend}
                                </Button>
                              </>
                            ) : null}
                            {campaign.status === "scheduled" &&
                            campaign.scheduled_at &&
                            new Date(campaign.scheduled_at).getTime() >
                              Date.now() ? (
                              <Button
                                disabled={
                                  !compatibility.canEdit ||
                                  cancelCampaign.isPending
                                }
                                size="sm"
                                variant="ghost"
                                onClick={() => cancel(campaign.id)}
                              >
                                <XCircle className="size-4" />
                                {t.cancelSchedule}
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            ) : (
              <EmptyState message={t.noCampaigns} />
            )}
          </CardContent>
        </Card>
      </section>

      <Sheet
        onOpenChange={(open) => {
          if (!open) setHistoryCampaign(null);
        }}
        open={Boolean(historyCampaign)}
      >
        <SheetContent
          className="w-full gap-0 overflow-y-auto sm:max-w-2xl"
          side="right"
        >
          <SheetHeader className="border-b pr-12">
            <SheetTitle>{t.performanceDetail}</SheetTitle>
            <SheetDescription>
              {historyCampaign
                ? `${historyCampaign.name} · ${t.recipientHistoryHint}`
                : t.recipientHistoryHint}
            </SheetDescription>
          </SheetHeader>
          <div className="grid gap-4 p-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.sent}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {historyAnalytics.isPending
                    ? "…"
                    : (historyAnalytics.data?.sent ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.openRate}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {historyAnalytics.isPending
                    ? "…"
                    : formatRate(historyAnalytics.data?.open_rate ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.metricCount(historyAnalytics.data?.opened ?? 0)}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.clickRate}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {historyAnalytics.isPending
                    ? "…"
                    : formatRate(historyAnalytics.data?.click_rate ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.metricCount(historyAnalytics.data?.clicked ?? 0)}
                </p>
              </div>
              <div className="rounded-md border px-3 py-2">
                <p className="text-xs text-muted-foreground">{t.recipients}</p>
                <p className="text-lg font-semibold tabular-nums">
                  {historyRecipients.isPending
                    ? "…"
                    : (historyRecipients.data?.total ?? 0).toLocaleString()}
                </p>
              </div>
            </div>
            {historyRecipients.isPending ? (
              <LoadingState label={t.loadingCampaigns} />
            ) : historyRecipients.error ? (
              <ErrorState error={historyRecipients.error} />
            ) : (historyRecipients.data?.recipients.length ?? 0) === 0 ? (
              <EmptyState message={t.noRecipientHistory} />
            ) : (
              <div className="max-h-[70vh] overflow-auto rounded-md border">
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
                    {historyRecipients.data?.recipients.map((row) => (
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
        </SheetContent>
      </Sheet>

      <Sheet onOpenChange={setComposeOpen} open={composeOpen}>
        <SheetContent
          className="w-full gap-0 overflow-y-auto sm:max-w-xl"
          side="right"
        >
          <SheetHeader className="border-b pr-12">
            <SheetTitle>{t.createCampaign}</SheetTitle>
            <SheetDescription>{t.composeHint}</SheetDescription>
          </SheetHeader>
          <form
            className="grid gap-4 p-4"
            onSubmit={form.handleSubmit(onSubmit)}
          >
            <label className="grid gap-2 text-sm font-medium">
              {t.campaignName}
              <Input {...form.register("name")} />
              {form.formState.errors.name ? (
                <span className="text-xs font-normal text-destructive">
                  {form.formState.errors.name.message}
                </span>
              ) : null}
            </label>
            <label className="grid gap-2 text-sm font-medium">
              {t.subject}
              <Input
                {...form.register("subject")}
                placeholder={selectedTemplate?.subject ?? ""}
              />
              {form.formState.errors.subject ? (
                <span className="text-xs font-normal text-destructive">
                  {form.formState.errors.subject.message}
                </span>
              ) : null}
            </label>
            <label className="grid gap-2 text-sm font-medium">
              {t.template}
              <Select
                value={selectedTemplateId}
                onValueChange={(value) =>
                  form.setValue("template_id", value, {
                    shouldValidate: true,
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.chooseTemplate} />
                </SelectTrigger>
                <SelectContent>
                  {(templates.data ?? []).map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.formState.errors.template_id ? (
                <span className="text-xs font-normal text-destructive">
                  {form.formState.errors.template_id.message}
                </span>
              ) : selectedTemplate && !selectedTemplate.published_version_id ? (
                <span className="text-xs font-normal text-amber-700 dark:text-amber-300">
                  {t.publishTemplateFirst}
                </span>
              ) : null}
            </label>
            <label className="grid gap-2 text-sm font-medium">
              {t.scheduleOptional}
              <Input type="datetime-local" {...form.register("scheduled_at")} />
              <span className="text-xs font-normal text-muted-foreground">
                {t.scheduleHint(localTimeZone)}
              </span>
              {form.formState.errors.scheduled_at ? (
                <span className="text-xs font-normal text-destructive">
                  {form.formState.errors.scheduled_at.message}
                </span>
              ) : null}
            </label>

            <div className="grid gap-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Users className="size-4" />
                {t.audience}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button
                  type="button"
                  variant={audienceMode === "all" ? "default" : "outline"}
                  onClick={() => setAudienceMode("all")}
                >
                  {t.allSubscribers}
                </Button>
                <Button
                  type="button"
                  variant={audienceMode === "tags" ? "default" : "outline"}
                  onClick={() => setAudienceMode("tags")}
                >
                  {t.byTag}
                </Button>
                <Button
                  type="button"
                  variant={audienceMode === "segments" ? "default" : "outline"}
                  onClick={() => setAudienceMode("segments")}
                >
                  {t.segments}
                </Button>
                <Button
                  type="button"
                  variant={audienceMode === "lists" ? "default" : "outline"}
                  onClick={() => setAudienceMode("lists")}
                >
                  {t.lists}
                </Button>
              </div>

              {audienceMode === "tags" ? (
                <div className="grid gap-3 rounded-lg border border-border p-3">
                  <div className="grid gap-2">
                    <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <Tags className="size-3" />
                      {t.include}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(tags.data ?? []).map((tag) => (
                        <Button
                          key={tag}
                          type="button"
                          size="sm"
                          variant={
                            includeTags.includes(tag) ? "default" : "outline"
                          }
                          onClick={() => toggleTag(tag, "include")}
                        >
                          {tag}
                        </Button>
                      ))}
                      {(tags.data ?? []).length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t.noSubscriberTags}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t.exclude}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(tags.data ?? []).map((tag) => (
                        <Button
                          key={tag}
                          type="button"
                          size="sm"
                          variant={
                            excludeTags.includes(tag) ? "default" : "outline"
                          }
                          onClick={() => toggleTag(tag, "exclude")}
                        >
                          {tag}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {audienceMode === "segments" ? (
                <div className="grid gap-3 rounded-lg border border-border p-3">
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t.includeAny}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(segments.data ?? []).map((segment) => (
                        <Button
                          key={segment.id}
                          onClick={() => toggleSegment(segment.id, "include")}
                          size="sm"
                          type="button"
                          variant={
                            includeSegments.includes(segment.id)
                              ? "default"
                              : "outline"
                          }
                        >
                          {segment.name} (
                          {segment.estimated_count ??
                            (segment as { estimatedCount?: number })
                              .estimatedCount ??
                            0}
                          )
                        </Button>
                      ))}
                      {(segments.data ?? []).length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t.createSegmentFirst}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t.exclude}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(segments.data ?? []).map((segment) => (
                        <Button
                          key={segment.id}
                          onClick={() => toggleSegment(segment.id, "exclude")}
                          size="sm"
                          type="button"
                          variant={
                            excludeSegments.includes(segment.id)
                              ? "default"
                              : "outline"
                          }
                        >
                          {segment.name}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {audienceMode === "lists" ? (
                <div className="grid gap-3 rounded-lg border border-border p-3">
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t.includeAny}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(lists.data ?? []).map((list) => (
                        <Button
                          key={list.id}
                          onClick={() => toggleList(list.id, "include")}
                          size="sm"
                          type="button"
                          variant={
                            includeLists.includes(list.id)
                              ? "default"
                              : "outline"
                          }
                        >
                          {list.name} ({list.member_count})
                        </Button>
                      ))}
                      {(lists.data ?? []).length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t.createListFirst}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t.exclude}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(lists.data ?? []).map((list) => (
                        <Button
                          key={`${list.id}-ex`}
                          onClick={() => toggleList(list.id, "exclude")}
                          size="sm"
                          type="button"
                          variant={
                            excludeLists.includes(list.id)
                              ? "default"
                              : "outline"
                          }
                        >
                          {list.name}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                {audienceEstimate.isLoading
                  ? t.estimatingAudience
                  : audienceEstimate.error
                    ? t.audienceEstimateUnavailable
                    : t.estimatedEligible(audienceEstimate.data?.count ?? 0)}
              </div>

              <div className="grid gap-3 rounded-lg border border-border p-3">
                <div className="flex items-center gap-3">
                  <Switch
                    checked={enableUtm}
                    id="campaign-utm"
                    onCheckedChange={setEnableUtm}
                  />
                  <Label htmlFor="campaign-utm" className="cursor-pointer">
                    {t.enableUtm}
                  </Label>
                </div>
                {enableUtm ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="grid gap-1">
                      <Label className="text-xs">{t.utmSource}</Label>
                      <Input
                        value={utmSource}
                        onChange={(event) => setUtmSource(event.target.value)}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">{t.utmMedium}</Label>
                      <Input
                        value={utmMedium}
                        onChange={(event) => setUtmMedium(event.target.value)}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">{t.utmCampaign}</Label>
                      <Input
                        placeholder={t.campaignName}
                        value={utmCampaign}
                        onChange={(event) => setUtmCampaign(event.target.value)}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button
                onClick={() => setComposeOpen(false)}
                type="button"
                variant="ghost"
              >
                {t.close}
              </Button>
              <Button
                disabled={!compatibility.canEdit || createCampaign.isPending}
                type="submit"
              >
                <Megaphone className="size-4" />
                {t.saveDraft}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <Dialog
        open={Boolean(reviewCampaign)}
        onOpenChange={(open) => {
          if (!open) {
            setReviewCampaign(null);
            setReviewPreview(null);
            setReviewTypedCount("");
            setReviewAcknowledged(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reviewIsScheduled ? t.reviewScheduledTitle : t.reviewSendTitle}
            </DialogTitle>
            <DialogDescription>{t.reviewDescription}</DialogDescription>
          </DialogHeader>
          {reviewCampaign ? (
            <div className="grid gap-3 text-sm">
              <div className="grid gap-1 rounded-md border border-border bg-muted/40 p-3">
                <span className="text-xs font-medium text-muted-foreground">
                  {t.sendingStore}
                </span>
                <span className="text-base font-semibold">
                  {reviewPreview?.store_name ?? "..."}
                </span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t.subject}
                </span>
                <span>{reviewCampaign.subject}</span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t.template}
                </span>
                <span>
                  {reviewedTemplate?.name ?? reviewCampaign.template_id}
                  {reviewedTemplate?.published_version_id
                    ? ` · ${t.published}`
                    : ` · ${t.notPublished}`}
                </span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t.audience}
                </span>
                <span>{tagList(reviewCampaign.subscriber_filter, t)}</span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t.recipients}
                </span>
                <span className="text-base font-semibold tabular-nums">
                  {reviewEstimate?.toLocaleString() ?? "..."}
                </span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t.schedule}
                </span>
                <span>
                  {reviewCampaign.scheduled_at
                    ? `${format(new Date(reviewCampaign.scheduled_at), "MMM d, yyyy HH:mm")} (${localTimeZone})`
                    : t.sendAsSoonAsQueued}
                </span>
                {reviewCampaign.scheduled_at ? (
                  <span className="text-xs text-muted-foreground">
                    {new Date(reviewCampaign.scheduled_at).toISOString()} UTC
                  </span>
                ) : null}
              </div>
              {reviewPreview && !reviewPreview.delivery_enabled ? (
                <p className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                  {t.deliveryOffWarning}
                </p>
              ) : null}
              {reviewPreview &&
              (reviewPreview.store_paused || reviewPreview.global_paused) ? (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  {t.pausedWarning}
                </p>
              ) : null}
              {reviewPreview &&
              reviewPreview.recipient_count > reviewPreview.cap_remaining ? (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  {t.capWarning(
                    reviewPreview.cap_remaining,
                    reviewPreview.daily_cap,
                  )}
                </p>
              ) : null}
              {reviewPreview &&
              needsTypedConfirmation(reviewPreview.recipient_count) ? (
                <label className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t.typeToConfirm(reviewPreview.recipient_count)}
                  </span>
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    value={reviewTypedCount}
                    onChange={(event) =>
                      setReviewTypedCount(
                        event.target.value.replace(/[^0-9]/g, ""),
                      )
                    }
                  />
                </label>
              ) : null}
              <label className="flex items-start gap-3 rounded-md border border-border p-3">
                <Checkbox
                  checked={reviewAcknowledged}
                  id="campaign-send-acknowledgement"
                  onCheckedChange={(checked) =>
                    setReviewAcknowledged(checked === true)
                  }
                />
                <span className="text-sm leading-5">{t.acknowledgement}</span>
              </label>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReviewCampaign(null)}
            >
              {t.cancel}
            </Button>
            <Button
              type="button"
              disabled={
                !compatibility.canEdit ||
                !reviewCampaign ||
                reviewEstimate === null ||
                !reviewPreview ||
                reviewPreview.recipient_count === 0 ||
                (needsTypedConfirmation(reviewPreview.recipient_count) &&
                  reviewTypedCount !== String(reviewPreview.recipient_count)) ||
                !reviewAcknowledged ||
                !reviewedTemplate?.published_version_id ||
                sendCampaign.isPending
              }
              onClick={() =>
                reviewCampaign ? queueCampaign(reviewCampaign.id) : undefined
              }
            >
              <Send className="size-4" />
              {reviewIsScheduled ? t.confirmSchedule : t.queueSend}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(testCampaign)}
        onOpenChange={(open) => (!open ? setTestCampaign(null) : null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.sendTest}</DialogTitle>
            <DialogDescription>
              {testCampaign ? testCampaign.name : t.campaignTest}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <label className="grid gap-2 text-sm font-medium">
              {t.testEmail}
              <Input
                value={testEmail}
                onChange={(event) => setTestEmail(event.target.value)}
                placeholder="test@example.com"
              />
            </label>
            {testCampaign ? (
              <Badge variant="outline">{testCampaign.subject}</Badge>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTestCampaign(null)}
            >
              {t.cancel}
            </Button>
            <Button
              type="button"
              disabled={
                !compatibility.canEdit ||
                !testCampaign ||
                !testEmail ||
                sendTest.isPending
              }
              onClick={sendCampaignTest}
            >
              <FlaskConical className="size-4" />
              {t.sendTest}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
