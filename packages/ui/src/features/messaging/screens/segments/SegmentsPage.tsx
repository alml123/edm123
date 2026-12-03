"use client";

import { Eye, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { Input } from "../../../../components/ui/input";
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

const copy = {
  zh: {
    title: "分群",
    description: "基于实时资料属性与标签构建可复用受众。",
    newSegment: "新建分群",
    savedAudiences: "已保存受众",
    loadingSegments: "加载分群",
    profiles: (count: string) => `${count} 个资料`,
    noSegments: "暂无分群。",
    editSegment: "编辑分群",
    newSegmentTitle: "新建分群",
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
    opEquals: "等于",
    opNotEquals: "不等于",
    opContains: "包含",
    opNotContains: "不包含",
    opGreater: "大于",
    opLess: "小于",
    opExists: "已知",
  },
  en: {
    title: "Segments",
    description:
      "Build reusable audiences from live profile properties and tags.",
    newSegment: "New segment",
    savedAudiences: "Saved audiences",
    loadingSegments: "Loading segments",
    profiles: (count: string) => `${count} profiles`,
    noSegments: "No segments yet.",
    editSegment: "Edit segment",
    newSegmentTitle: "New segment",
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
    opEquals: "equals",
    opNotEquals: "does not equal",
    opContains: "contains",
    opNotContains: "does not contain",
    opGreater: "is greater than",
    opLess: "is less than",
    opExists: "is known",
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
        ["properties.last_order_at", "Last order date"],
        ["properties.last_engaged_at", "Last email engagement"],
        ["properties.emails_received_count", "Emails received"],
        ["subscribed_at", "Subscribed at"],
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
        ["within_days", "within last N days"],
        ["older_than_days", "older than N days"],
      ] as Array<[SegmentOperator, string]>,
    [t],
  );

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

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description ?? "");
    setMatch(selected.rules.match);
    setConditions(
      selected.rules.conditions.length
        ? selected.rules.conditions
        : [blankCondition],
    );
    setPreview(null);
  }, [selected]);

  const rules: SegmentRuleGroup = { conditions, match };

  function reset() {
    setSelected(null);
    setName("");
    setDescription("");
    setMatch("all");
    setConditions([blankCondition]);
    setPreview(null);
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
      reset();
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
          <Button onClick={reset} variant="outline">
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

      <section className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{t.savedAudiences}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {segments.isPending ? (
              <LoadingState label={t.loadingSegments} />
            ) : segments.error ? null : (segments.data ?? []).length ? (
              (segments.data ?? []).map((segment) => (
                <button
                  className={`grid gap-1 rounded-md border p-3 text-left transition-colors hover:bg-accent ${
                    selected?.id === segment.id ? "bg-accent" : ""
                  }`}
                  key={segment.id}
                  onClick={() => setSelected(segment)}
                  type="button"
                >
                  <span className="font-medium">{segment.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {t.profiles(
                      Number(
                        segment.estimated_count ??
                          (segment as { estimatedCount?: number })
                            .estimatedCount ??
                          0,
                      ).toLocaleString(),
                    )}
                  </span>
                  <StatusBadge value={segment.status} />
                </button>
              ))
            ) : (
              <EmptyState message={t.noSegments} />
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>
                {selected ? t.editSegment : t.newSegmentTitle}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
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
                {selected ? (
                  <Button
                    disabled={!compatibility.canEdit || remove.isPending}
                    onClick={async () => {
                      await remove.mutateAsync(selected.id);
                      toast.success(t.segmentArchived);
                      reset();
                    }}
                    type="button"
                    variant="destructive"
                  >
                    <Trash2 className="size-4" />
                    {t.archive}
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {preview ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {t.matchingProfiles(preview.count.toLocaleString())}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid gap-1 text-sm text-muted-foreground">
                  {preview.sample.length
                    ? preview.sample.map((profile) => (
                        <span key={profile.id}>{profile.email}</span>
                      ))
                    : t.noSample}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </section>
    </div>
  );
}
