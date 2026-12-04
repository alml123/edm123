"use client";

import { Eye, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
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
import { Textarea } from "../../../../components/ui/textarea";
import { adminFetch, jsonBody } from "../../admin-api";
import type {
  EmailSegment,
  SegmentCondition,
  SegmentOperator,
  SegmentRuleGroup,
} from "../../admin-types";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import { useMessagingCompatibility } from "../../contract";
import { useStoreScope } from "../../store-scope";
import {
  useAdminCreate,
  useAdminDelete,
  useAdminPatch,
  useEmailSegments,
} from "../../use-admin";
import { useDocumentLocale } from "../../use-document-locale";

const blankCondition: SegmentCondition = {
  field: "tags",
  operator: "contains",
  value: "",
};

function segmentCount(segment: EmailSegment): number {
  return Number(
    segment.estimated_count ??
      (segment as { estimatedCount?: number }).estimatedCount ??
      0,
  );
}

function formatTimestamp(value: string | null | undefined, locale: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-NZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

const copy = {
  zh: {
    title: "分群",
    description: "基于实时资料属性与标签构建可复用受众。",
    newSegment: "新建分群",
    loadingSegments: "加载分群",
    profiles: (count: string) => count,
    profilesHeader: "人数",
    statusHeader: "状态",
    updatedHeader: "更新时间",
    nameHeader: "名称",
    noSegments: "暂无分群。",
    editSegment: "编辑分群",
    newSegmentTitle: "新建分群",
    editorHint: "定义规则并预览匹配资料，保存后即可用于活动与流程。",
    name: "名称",
    namePlaceholder: "高互动客户",
    match: "匹配",
    allConditions: "全部条件",
    anyCondition: "任一条件",
    descriptionLabel: "描述",
    valuePlaceholder: "值",
    removeCondition: "移除条件",
    addCondition: "添加条件",
    previewAudience: "预览受众",
    saveSegment: "保存分群",
    archive: "归档",
    close: "关闭",
    matchingProfiles: (count: string) => `${count} 个匹配资料`,
    noSample: "没有符合这些规则的示例资料。",
    previewFailed: "无法预览分群",
    nameRequired: "分群名称为必填项",
    completeConditions: "请完善每条分群条件",
    segmentUpdated: "分群已更新",
    segmentCreated: "分群已创建",
    saveFailed: "保存分群失败",
    segmentArchived: "分群已归档",
    fieldSubscribed: "订阅状态",
    fieldSource: "订阅来源",
    fieldTag: "标签",
    fieldFirstName: "名",
    fieldLastName: "姓",
    fieldOrderCount: "订单数",
    fieldTotalSpent: "累计消费",
    fieldLastOrder: "最近下单",
    fieldLastEngaged: "最近邮件互动",
    fieldEmailsReceived: "已收邮件数",
    fieldSubscribedAt: "订阅时间",
    opEquals: "等于",
    opNotEquals: "不等于",
    opContains: "包含",
    opNotContains: "不包含",
    opGreater: "大于",
    opLess: "小于",
    opExists: "已知",
    opWithinDays: "最近 N 天内",
    opOlderThanDays: "早于 N 天",
  },
  en: {
    title: "Segments",
    description:
      "Build reusable audiences from live profile properties and tags.",
    newSegment: "Create segment",
    loadingSegments: "Loading segments",
    profiles: (count: string) => count,
    profilesHeader: "Profiles",
    statusHeader: "Status",
    updatedHeader: "Updated",
    nameHeader: "Name",
    noSegments: "No segments yet.",
    editSegment: "Edit segment",
    newSegmentTitle: "Create segment",
    editorHint:
      "Define rules, preview matching profiles, then save for campaigns and flows.",
    name: "Name",
    namePlaceholder: "Engaged customers",
    match: "Match",
    allConditions: "All conditions",
    anyCondition: "Any condition",
    descriptionLabel: "Description",
    valuePlaceholder: "Value",
    removeCondition: "Remove condition",
    addCondition: "Add condition",
    previewAudience: "Preview audience",
    saveSegment: "Save segment",
    archive: "Archive",
    close: "Close",
    matchingProfiles: (count: string) => `${count} matching profiles`,
    noSample: "No sample profiles match these rules.",
    previewFailed: "Could not preview segment",
    nameRequired: "Segment name is required",
    completeConditions: "Complete every segment condition",
    segmentUpdated: "Segment updated",
    segmentCreated: "Segment created",
    saveFailed: "Segment save failed",
    segmentArchived: "Segment archived",
    fieldSubscribed: "Subscription status",
    fieldSource: "Subscription source",
    fieldTag: "Tag",
    fieldFirstName: "First name",
    fieldLastName: "Last name",
    fieldOrderCount: "Order count",
    fieldTotalSpent: "Total spent",
    fieldLastOrder: "Last order date",
    fieldLastEngaged: "Last email engagement",
    fieldEmailsReceived: "Emails received",
    fieldSubscribedAt: "Subscribed at",
    opEquals: "equals",
    opNotEquals: "does not equal",
    opContains: "contains",
    opNotContains: "does not contain",
    opGreater: "is greater than",
    opLess: "is less than",
    opExists: "is known",
    opWithinDays: "within last N days",
    opOlderThanDays: "older than N days",
  },
} as const;

export default function SegmentsPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const compatibility = useMessagingCompatibility();
  const { storeId } = useStoreScope();
  const segments = useEmailSegments();
  const create = useAdminCreate<{
    description: string | null;
    name: string;
    rules: SegmentRuleGroup;
    status: "active";
  }>("email-segments", ["email-segments"]);
  const update = useAdminPatch<{
    description: string | null;
    id: string;
    name: string;
    rules: SegmentRuleGroup;
    status: "active";
  }>("email-segments", ["email-segments"]);
  const remove = useAdminDelete("email-segments", ["email-segments"]);

  const fields = useMemo(
    () =>
      [
        ["subscribed", t.fieldSubscribed],
        ["subscription_source", t.fieldSource],
        ["tags", t.fieldTag],
        ["first_name", t.fieldFirstName],
        ["last_name", t.fieldLastName],
        ["properties.order_count", t.fieldOrderCount],
        ["properties.total_spent", t.fieldTotalSpent],
        ["properties.last_order_at", t.fieldLastOrder],
        ["properties.last_engaged_at", t.fieldLastEngaged],
        ["properties.emails_received_count", t.fieldEmailsReceived],
        ["subscribed_at", t.fieldSubscribedAt],
      ] as const,
    [t],
  );

  const operators = useMemo(
    () =>
      [
        ["equals", t.opEquals],
        ["not_equals", t.opNotEquals],
        ["contains", t.opContains],
        ["not_contains", t.opNotContains],
        ["greater_than", t.opGreater],
        ["less_than", t.opLess],
        ["exists", t.opExists],
        ["within_days", t.opWithinDays],
        ["older_than_days", t.opOlderThanDays],
      ] as Array<[SegmentOperator, string]>,
    [t],
  );

  const [editorOpen, setEditorOpen] = useState(false);
  const [selected, setSelected] = useState<EmailSegment | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [match, setMatch] = useState<"all" | "any">("all");
  const [conditions, setConditions] = useState<SegmentCondition[]>([
    blankCondition,
  ]);
  const [preview, setPreview] = useState<{
    count: number;
    sample: Array<{ email: string; id: string }>;
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const rows = useMemo(() => {
    const list = segments.data ?? [];
    return [...list].sort((a, b) => {
      const aTime = Date.parse(a.updated_at ?? a.created_at ?? "") || 0;
      const bTime = Date.parse(b.updated_at ?? b.created_at ?? "") || 0;
      return bTime - aTime;
    });
  }, [segments.data]);

  useEffect(() => {
    if (!editorOpen) return;
    if (selected) {
      setName(selected.name);
      setDescription(selected.description ?? "");
      setMatch(selected.rules.match);
      setConditions(
        selected.rules.conditions.length
          ? selected.rules.conditions
          : [blankCondition],
      );
    } else {
      setName("");
      setDescription("");
      setMatch("all");
      setConditions([blankCondition]);
    }
    setPreview(null);
  }, [editorOpen, selected]);

  const rules: SegmentRuleGroup = { conditions, match };

  function openCreate() {
    setSelected(null);
    setEditorOpen(true);
  }

  function openEdit(segment: EmailSegment) {
    setSelected(segment);
    setEditorOpen(true);
  }

  function closeEditor(open: boolean) {
    setEditorOpen(open);
    if (!open) {
      setSelected(null);
      setPreview(null);
    }
  }

  async function previewRules() {
    setPreviewing(true);
    try {
      const result = await adminFetch<{
        count: number;
        sample: Array<{ email: string; id: string }>;
      }>(
        "email-segments/preview",
        jsonBody({ rules, store_id: storeId ?? undefined }),
      );
      setPreview(result);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.previewFailed,
      );
    } finally {
      setPreviewing(false);
    }
  }

  async function save() {
    if (!name.trim()) {
      toast.error(t.nameRequired);
      return;
    }
    if (
      conditions.some(
        (condition) =>
          !condition.field ||
          (condition.operator !== "exists" &&
            String(condition.value ?? "").trim() === ""),
      )
    ) {
      toast.error(t.completeConditions);
      return;
    }
    try {
      const input = {
        description: description.trim() || null,
        name: name.trim(),
        rules,
        status: "active" as const,
      };
      if (selected) {
        await update.mutateAsync({ ...input, id: selected.id });
      } else {
        await create.mutateAsync(input);
      }
      toast.success(selected ? t.segmentUpdated : t.segmentCreated);
      closeEditor(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.saveFailed,
      );
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        actions={
          <Button
            disabled={!compatibility.canEdit}
            onClick={openCreate}
            type="button"
          >
            <Plus className="size-4" />
            {t.newSegment}
          </Button>
        }
        description={t.description}
        title={t.title}
      />

      {segments.error ? (
        <ErrorState
          error={segments.error}
          onRetry={() => void segments.refetch()}
        />
      ) : null}

      <div className="rounded-lg border bg-card">
        {segments.isPending ? (
          <div className="p-6">
            <LoadingState label={t.loadingSegments} />
          </div>
        ) : segments.error ? null : rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.nameHeader}</TableHead>
                <TableHead className="text-right">{t.profilesHeader}</TableHead>
                <TableHead>{t.statusHeader}</TableHead>
                <TableHead>{t.updatedHeader}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((segment) => (
                <TableRow
                  className="cursor-pointer"
                  key={segment.id}
                  onClick={() => openEdit(segment)}
                >
                  <TableCell>
                    <div className="grid gap-0.5">
                      <span className="font-medium">{segment.name}</span>
                      {segment.description ? (
                        <span className="line-clamp-1 text-xs text-muted-foreground">
                          {segment.description}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {t.profiles(segmentCount(segment).toLocaleString())}
                  </TableCell>
                  <TableCell>
                    <StatusBadge value={segment.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatTimestamp(
                      segment.updated_at ??
                        segment.last_evaluated_at ??
                        segment.created_at,
                      locale,
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="p-6">
            <EmptyState message={t.noSegments} />
          </div>
        )}
      </div>

      <Sheet onOpenChange={closeEditor} open={editorOpen}>
        <SheetContent
          className="w-full gap-0 overflow-y-auto sm:max-w-xl"
          side="right"
        >
          <SheetHeader className="border-b pr-12">
            <SheetTitle>
              {selected ? t.editSegment : t.newSegmentTitle}
            </SheetTitle>
            <SheetDescription>{t.editorHint}</SheetDescription>
          </SheetHeader>

          <div className="grid gap-4 p-4">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium">
                {t.name}
                <Input
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t.namePlaceholder}
                  value={name}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                {t.match}
                <select
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                  onChange={(event) =>
                    setMatch(event.target.value as "all" | "any")
                  }
                  value={match}
                >
                  <option value="all">{t.allConditions}</option>
                  <option value="any">{t.anyCondition}</option>
                </select>
              </label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              {t.descriptionLabel}
              <Textarea
                onChange={(event) => setDescription(event.target.value)}
                value={description}
              />
            </label>

            <div className="grid gap-2">
              {conditions.map((condition, index) => (
                <div
                  className="grid gap-2 rounded-md border p-3 md:grid-cols-[1fr_1fr_1fr_auto]"
                  key={`${index}-${condition.field}`}
                >
                  <select
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                    onChange={(event) =>
                      setConditions((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, field: event.target.value }
                            : item,
                        ),
                      )
                    }
                    value={condition.field}
                  >
                    {fields.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                    onChange={(event) =>
                      setConditions((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? {
                                ...item,
                                operator: event.target
                                  .value as SegmentOperator,
                              }
                            : item,
                        ),
                      )
                    }
                    value={condition.operator}
                  >
                    {operators.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <Input
                    disabled={condition.operator === "exists"}
                    onChange={(event) =>
                      setConditions((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, value: event.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder={t.valuePlaceholder}
                    value={String(condition.value ?? "")}
                  />
                  <Button
                    aria-label={t.removeCondition}
                    disabled={conditions.length === 1}
                    onClick={() =>
                      setConditions((current) =>
                        current.filter((_, itemIndex) => itemIndex !== index),
                      )
                    }
                    size="icon"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
              <Button
                className="w-fit"
                onClick={() =>
                  setConditions((current) => [
                    ...current,
                    { ...blankCondition },
                  ])
                }
                type="button"
                variant="outline"
              >
                <Plus className="size-4" />
                {t.addCondition}
              </Button>
            </div>

            {preview ? (
              <div className="grid gap-2 rounded-md border p-3">
                <p className="text-sm font-medium">
                  {t.matchingProfiles(preview.count.toLocaleString())}
                </p>
                <div className="grid gap-1 text-sm text-muted-foreground">
                  {preview.sample.length
                    ? preview.sample.map((profile) => (
                        <span key={profile.id}>{profile.email}</span>
                      ))
                    : t.noSample}
                </div>
              </div>
            ) : null}
          </div>

          <SheetFooter className="border-t sm:flex-row sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!compatibility.canEdit || previewing}
                onClick={previewRules}
                type="button"
                variant="outline"
              >
                <Eye className="size-4" />
                {t.previewAudience}
              </Button>
              {selected ? (
                <Button
                  disabled={!compatibility.canEdit || remove.isPending}
                  onClick={async () => {
                    await remove.mutateAsync(selected.id);
                    toast.success(t.segmentArchived);
                    closeEditor(false);
                  }}
                  type="button"
                  variant="destructive"
                >
                  <Trash2 className="size-4" />
                  {t.archive}
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => closeEditor(false)}
                type="button"
                variant="ghost"
              >
                {t.close}
              </Button>
              <Button
                disabled={
                  !compatibility.canEdit ||
                  create.isPending ||
                  update.isPending
                }
                onClick={save}
                type="button"
              >
                <Save className="size-4" />
                {t.saveSegment}
              </Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
