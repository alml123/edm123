"use client";

import { format } from "date-fns";
import {
  Activity,
  Download,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";

import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../../components/ui/dialog";
import { Input } from "../../../../components/ui/input";
import { Label } from "../../../../components/ui/label";
import { Switch } from "../../../../components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import type { EmailSubscriber } from "../../admin-types";
import { adminFetch } from "../../admin-api";
import { useMessagingCompatibility } from "../../contract";
import {
  useAdminCreate,
  useAdminDelete,
  useAdminPatch,
  useDashboardStats,
  useEmailSubscribers,
} from "../../use-admin";
import {
  useDocumentLocale,
  type UiLocale,
} from "../../use-document-locale";

const PAGE_SIZE = 25;

interface SubscriberForm {
  email: string;
  first_name: string;
  last_name: string;
  subscription_source: string;
  subscribed: boolean;
  tags: string;
}

const emptyForm: SubscriberForm = {
  email: "",
  first_name: "",
  last_name: "",
  subscription_source: "",
  subscribed: true,
  tags: "",
};

const copy = {
  zh: {
    title: "资料库",
    description: "搜索客户资料、查看同意与消息活动，并管理受众数据。",
    importing: "导入中…",
    importCsv: "导入 CSV",
    exportCsv: "导出 CSV",
    addProfile: "添加资料",
    total: "总计",
    active: "有效",
    unsubscribed: "已退订",
    profiles: "资料库",
    searchPlaceholder: "按邮箱、姓名或来源搜索",
    loading: "加载资料",
    email: "邮箱",
    name: "姓名",
    source: "来源",
    status: "状态",
    tags: "标签",
    tagsPlaceholder: "vip, newsletter, winback",
    tagsHint: "用逗号分隔多个标签。",
    subscribed: "已订阅",
    actions: "操作",
    activity: "活动",
    edit: "编辑",
    delete: "删除",
    subscriberCount: (n: number) =>
      `${n} 位订阅者`,
    filtered: "（已筛选）",
    pageOf: (current: number, total: number) =>
      `第 ${current} 页，共 ${total} 页`,
    previous: "上一页",
    next: "下一页",
    noMatch: "没有符合此搜索的订阅者。",
    noSubscribers: "暂无订阅者。",
    profileActivity: "资料活动",
    timelineDescription:
      "按时间顺序显示订单、同意变更、送达、流程进入与抑制记录。",
    loadingTimeline: "加载时间线…",
    noActivity: "此资料尚无活动记录。",
    orderEvent: (name: string, amount: string, currency: string) =>
      `订单 ${name} · ${currency} ${amount}`,
    unknownOrder: "未知订单",
    editSubscriber: "编辑订阅者",
    addSubscriber: "添加订阅者",
    editDescription: "更新此联系人的详情与同意状态。",
    addDescription: "手动将联系人加入订阅列表。",
    emailRequired: "邮箱 *",
    firstName: "名",
    lastName: "姓",
    sourcePlaceholder: "例如 popup、checkout、footer、manual",
    cancel: "取消",
    saveChanges: "保存更改",
    validEmailRequired: "需要有效的邮箱地址",
    subscriberUpdated: "订阅者已更新",
    subscriberAdded: "订阅者已添加",
    saveFailed: "保存订阅者失败",
    deleteConfirm: (email: string) =>
      `删除 ${email}？此操作无法撤销。`,
    subscriberDeleted: "订阅者已删除",
    deleteFailed: "删除订阅者失败",
    noValidRows: "未找到有效行。CSV 需要包含 email 列。",
    importConfirm: (n: number) =>
      `导入 ${n} 个资料并标记为已订阅？`,
    imported: (imported: number, failed: number) =>
      `已导入 ${imported}${failed ? `，${failed} 个失败（可能是重复）` : ""}`,
    importFailed: "导入 CSV 失败",
    consentChanged: "同意状态已变更",
    unknownSource: "未知来源",
    emailEvent: (type: string, template: string) =>
      `邮件 ${type} · ${template}`,
    unknownTemplate: "未知模板",
    flowRun: (flow: string, status: string) => `流程 ${flow} · ${status}`,
    unknownFlow: "未知",
    unknownStatus: "未知状态",
    suppressed: "已抑制",
  },
  en: {
    title: "Profiles",
    description:
      "Search customer profiles, inspect consent and messaging activity, and manage audience data.",
    importing: "Importing…",
    importCsv: "Import CSV",
    exportCsv: "Export CSV",
    addProfile: "Add profile",
    total: "Total",
    active: "Active",
    unsubscribed: "Unsubscribed",
    profiles: "Profiles",
    searchPlaceholder: "Search by email, name, or source",
    loading: "Loading profiles",
    email: "Email",
    name: "Name",
    source: "Source",
    status: "Status",
    tags: "Tags",
    tagsPlaceholder: "vip, newsletter, winback",
    tagsHint: "Separate multiple tags with commas.",
    subscribed: "Subscribed",
    actions: "Actions",
    activity: "Activity",
    edit: "Edit",
    delete: "Delete",
    subscriberCount: (n: number) =>
      `${n} subscriber${n === 1 ? "" : "s"}`,
    filtered: " (filtered)",
    pageOf: (current: number, total: number) =>
      `Page ${current} of ${total}`,
    previous: "Previous",
    next: "Next",
    noMatch: "No subscribers match this search.",
    noSubscribers: "No subscribers yet.",
    profileActivity: "Profile activity",
    timelineDescription:
      "Orders, consent changes, deliveries, flow entries, and suppressions in chronological order.",
    loadingTimeline: "Loading timeline…",
    noActivity: "No activity has been recorded for this profile.",
    orderEvent: (name: string, amount: string, currency: string) =>
      `Order ${name} · ${currency} ${amount}`,
    unknownOrder: "Unknown order",
    editSubscriber: "Edit subscriber",
    addSubscriber: "Add subscriber",
    editDescription: "Update this contact's details and consent state.",
    addDescription: "Manually add a contact to the subscriber list.",
    emailRequired: "Email *",
    firstName: "First name",
    lastName: "Last name",
    sourcePlaceholder: "e.g. popup, checkout, footer, manual",
    cancel: "Cancel",
    saveChanges: "Save changes",
    validEmailRequired: "A valid email is required",
    subscriberUpdated: "Subscriber updated",
    subscriberAdded: "Subscriber added",
    saveFailed: "Failed to save subscriber",
    deleteConfirm: (email: string) =>
      `Delete ${email}? This cannot be undone.`,
    subscriberDeleted: "Subscriber deleted",
    deleteFailed: "Failed to delete subscriber",
    noValidRows: "No valid rows found. The CSV needs an 'email' column.",
    importConfirm: (n: number) =>
      `Import ${n} profile${n === 1 ? "" : "s"} and mark them subscribed?`,
    imported: (imported: number, failed: number) =>
      `Imported ${imported}${failed ? `, ${failed} failed (likely duplicates)` : ""}`,
    importFailed: "Failed to import CSV",
    consentChanged: "Consent changed",
    unknownSource: "unknown source",
    emailEvent: (type: string, template: string) =>
      `Email ${type} · ${template}`,
    unknownTemplate: "unknown template",
    flowRun: (flow: string, status: string) => `Flow ${flow} · ${status}`,
    unknownFlow: "unknown",
    unknownStatus: "unknown status",
    suppressed: "Suppressed",
  },
} as const;

type SubCopy = (typeof copy)[UiLocale];

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : format(date, "MMM d, yyyy");
}

function parseCsv(content: string): Array<Record<string, string>> {
  const lines = content.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];

  const headers = lines[0]
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/['"]/g, ""));
  const rows: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].match(/("([^"]*(?:""[^"]*)*)"|[^,]*)/g) || [];
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      let value = values[index]?.trim() || "";
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1).replace(/""/g, '"');
      }
      row[header] = value;
    });
    if (row.email) rows.push(row);
  }

  return rows;
}

function timelineLabel(
  kind: "consent" | "email_event" | "flow_run" | "order" | "suppression",
  data: Record<string, unknown>,
  t: SubCopy,
) {
  if (kind === "order") {
    const amount = Number(data.amount ?? 0);
    return t.orderEvent(
      String(data.order_name ?? data.order_id ?? t.unknownOrder),
      amount.toLocaleString(undefined, {
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }),
      String(data.currency ?? "NZD"),
    );
  }
  if (kind === "consent") {
    return `${String(data.action ?? t.consentChanged)} · ${String(data.source ?? t.unknownSource)}`;
  }
  if (kind === "email_event") {
    return t.emailEvent(
      String(data.event_type ?? "event"),
      String(data.template_id ?? t.unknownTemplate),
    );
  }
  if (kind === "flow_run") {
    return t.flowRun(
      String(data.flow_id ?? t.unknownFlow),
      String(data.status ?? t.unknownStatus),
    );
  }
  return `${String(data.reason ?? t.suppressed)} · ${String(data.source ?? t.unknownSource)}`;
}

export default function SubscribersPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const compatibility = useMessagingCompatibility();
  const dashboardStats = useDashboardStats();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const subscribers = useEmailSubscribers({
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
    q: debouncedSearch,
  });
  const createSubscriber = useAdminCreate<Record<string, unknown>>(
    "email-subscribers",
    ["email-subscribers", "dashboard"],
  );
  const updateSubscriber = useAdminPatch<
    Record<string, unknown> & { id: string }
  >("email-subscribers", ["email-subscribers", "dashboard"]);
  const deleteSubscriber = useAdminDelete("email-subscribers", [
    "email-subscribers",
    "dashboard",
  ]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmailSubscriber | null>(null);
  const [form, setForm] = useState<SubscriberForm>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [profile, setProfile] = useState<EmailSubscriber | null>(null);
  const timeline = useQuery({
    enabled: Boolean(profile),
    queryFn: () =>
      adminFetch<{
        subscriber: EmailSubscriber;
        timeline: Array<{
          at?: string | null;
          data: Record<string, unknown>;
          kind: "consent" | "email_event" | "flow_run" | "order" | "suppression";
        }>;
      }>(`v2/profiles/${profile?.id}/timeline`),
    queryKey: ["messaging", "profiles", profile?.id, "timeline"],
  });

  const pageRows = subscribers.data?.items ?? [];
  const matchedTotal = subscribers.data?.total ?? 0;
  const stats = useMemo(() => {
    const total = dashboardStats.data?.subscribers ?? matchedTotal;
    const subscribed = dashboardStats.data?.active_subscribers ?? 0;
    return {
      total,
      subscribed,
      unsubscribed: Math.max(total - subscribed, 0),
    };
  }, [dashboardStats.data, matchedTotal]);

  const totalPages = Math.max(1, Math.ceil(matchedTotal / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);

  function openAdd() {
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(subscriber: EmailSubscriber) {
    const rawTags = subscriber.properties?.tags;
    const tags = Array.isArray(rawTags)
      ? rawTags.filter((tag): tag is string => typeof tag === "string")
      : [];
    setEditing(subscriber);
    setForm({
      email: subscriber.email,
      first_name: subscriber.first_name ?? "",
      last_name: subscriber.last_name ?? "",
      subscription_source: subscriber.subscription_source ?? "",
      subscribed: subscriber.subscribed,
      tags: tags.join(", "),
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function save() {
    if (!compatibility.canEdit) return;
    const email = form.email.trim();
    if (!email || !email.includes("@")) {
      setFormError(t.validEmailRequired);
      return;
    }

    const nextTags = form.tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    const existingProperties =
      editing?.properties && typeof editing.properties === "object"
        ? { ...editing.properties }
        : {};
    const payload = {
      email,
      first_name: form.first_name.trim() || null,
      last_name: form.last_name.trim() || null,
      subscription_source: form.subscription_source.trim() || null,
      subscribed: form.subscribed,
      properties: {
        ...existingProperties,
        tags: nextTags,
      },
    };

    try {
      if (editing) {
        await updateSubscriber.mutateAsync({
          ...payload,
          id: editing.id,
          unsubscribed_at: form.subscribed
            ? null
            : (editing.unsubscribed_at ?? new Date().toISOString()),
        });
        toast.success(t.subscriberUpdated);
      } else {
        await createSubscriber.mutateAsync({
          ...payload,
          subscribed_at: form.subscribed ? new Date().toISOString() : null,
        });
        toast.success(t.subscriberAdded);
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : t.saveFailed,
      );
    }
  }

  async function remove(subscriber: EmailSubscriber) {
    if (!compatibility.canEdit) return;
    if (!window.confirm(t.deleteConfirm(subscriber.email))) return;
    try {
      await deleteSubscriber.mutateAsync(subscriber.id);
      toast.success(t.subscriberDeleted);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.deleteFailed,
      );
    }
  }

  async function importCsv(event: React.ChangeEvent<HTMLInputElement>) {
    if (!compatibility.canEdit) return;
    const file = event.target.files?.[0];
    if (!file) return;

    setImporting(true);
    try {
      const rows = parseCsv(await file.text());
      if (rows.length === 0) {
        toast.error(t.noValidRows);
        return;
      }
      if (!window.confirm(t.importConfirm(rows.length))) {
        return;
      }

      const mapped = rows.map((row) => ({
        email: (row.email || row.e_mail || row["e-mail"] || "").trim(),
        first_name:
          row.first_name ||
          row.firstname ||
          row["first name"] ||
          row.name?.split(" ")[0] ||
          null,
        last_name:
          row.last_name ||
          row.lastname ||
          row["last name"] ||
          row.name?.split(" ").slice(1).join(" ") ||
          null,
        subscription_source:
          row.source || row.subscription_source || "admin_import",
        subscribed: true,
        subscribed_at: new Date().toISOString(),
      }));

      const results = await Promise.allSettled(
        mapped
          .filter((row) => row.email)
          .map((row) => createSubscriber.mutateAsync(row)),
      );
      const imported = results.filter(
        (result) => result.status === "fulfilled",
      ).length;
      const failed = results.length - imported;
      toast.success(t.imported(imported, failed));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.importFailed,
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function exportCsv() {
    try {
      const params = new URLSearchParams({
        limit: "200",
        offset: "0",
      });
      if (debouncedSearch) params.set("q", debouncedSearch);
      const payload = await adminFetch<{
        email_subscribers?: EmailSubscriber[];
        total?: number;
      }>(`email-subscribers?${params.toString()}`);
      const rows = payload.email_subscribers ?? [];
      const headers = [
        "email",
        "first_name",
        "last_name",
        "subscribed",
        "subscription_source",
        "subscribed_at",
      ];
      const csv = [
        headers.join(","),
        ...rows.map((s) =>
          [
            `"${s.email}"`,
            `"${s.first_name || ""}"`,
            `"${s.last_name || ""}"`,
            s.subscribed ? "true" : "false",
            `"${s.subscription_source || ""}"`,
            s.subscribed_at || "",
          ].join(","),
        ),
      ].join("\n");

      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `subscribers-${new Date().toISOString().split("T")[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      if ((payload.total ?? rows.length) > rows.length) {
        toast.message(
          `Exported first ${rows.length} of ${payload.total} subscribers`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.importFailed);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={importCsv}
              className="hidden"
            />
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={!compatibility.canEdit || importing}
            >
              <Upload className="size-4" />
              {importing ? t.importing : t.importCsv}
            </Button>
            <Button
              variant="outline"
              onClick={() => void exportCsv()}
              disabled={matchedTotal === 0}
            >
              <Download className="size-4" />
              {t.exportCsv}
            </Button>
            <Button disabled={!compatibility.canEdit} onClick={openAdd}>
              <Plus className="size-4" />
              {t.addProfile}
            </Button>
          </div>
        }
      />

      {subscribers.error ? (
        <ErrorState
          error={subscribers.error}
          onRetry={() => void subscribers.refetch()}
        />
      ) : null}

      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t.total}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{stats.total}</p>
          </CardContent>
        </Card>
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t.active}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-emerald-600">
              {stats.subscribed}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t.unsubscribed}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-muted-foreground">
              {stats.unsubscribed}
            </p>
          </CardContent>
        </Card>
      </section>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="size-4" />
            {t.profiles}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Input
            placeholder={t.searchPlaceholder}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />

          {subscribers.isPending ? (
            <LoadingState label={t.loading} />
          ) : subscribers.error ? null : pageRows.length > 0 ? (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.email}</TableHead>
                    <TableHead>{t.name}</TableHead>
                    <TableHead>{t.source}</TableHead>
                    <TableHead>{t.status}</TableHead>
                    <TableHead>{t.tags}</TableHead>
                    <TableHead>Spend</TableHead>
                    <TableHead>{t.subscribed}</TableHead>
                    <TableHead className="text-right">{t.actions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageRows.map((subscriber) => {
                    const name = [subscriber.first_name, subscriber.last_name]
                      .filter(Boolean)
                      .join(" ");
                    const rawTags = subscriber.properties?.tags;
                    const tags = Array.isArray(rawTags)
                      ? (rawTags as string[]).filter(
                          (tag) => !String(tag).startsWith("klaviyo:"),
                        )
                      : [];
                    const spent = Number(
                      (subscriber.properties as { total_spent?: number } | null)
                        ?.total_spent,
                    );
                    const orders = Number(
                      (subscriber.properties as { order_count?: number } | null)
                        ?.order_count,
                    );
                    return (
                      <TableRow key={subscriber.id}>
                        <TableCell className="font-medium">
                          {subscriber.email}
                        </TableCell>
                        <TableCell>{name || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {subscriber.subscription_source ?? "—"}
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            value={
                              subscriber.subscribed ? "active" : "unsubscribed"
                            }
                          />
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {tags.length ? tags.slice(0, 3).join(", ") : "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {Number.isFinite(spent)
                            ? `${spent.toLocaleString()} (${Number.isFinite(orders) ? orders : 0})`
                            : "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDate(subscriber.subscribed_at)}
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title={t.activity}
                              onClick={() => setProfile(subscriber)}
                            >
                              <Activity className="size-4" />
                            </Button>
                            <Button
                              aria-label={`${t.edit} ${subscriber.email}`}
                              disabled={!compatibility.canEdit}
                              size="icon-sm"
                              variant="ghost"
                              title={t.edit}
                              onClick={() => openEdit(subscriber)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              aria-label={`${t.delete} ${subscriber.email}`}
                              disabled={!compatibility.canEdit}
                              size="icon-sm"
                              variant="ghost"
                              title={t.delete}
                              onClick={() => remove(subscriber)}
                            >
                              <Trash2 className="size-4 text-red-600" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>
                  {t.subscriberCount(matchedTotal)}
                  {debouncedSearch ? t.filtered : ""}
                </span>
                <div className="flex items-center gap-2">
                  <span>{t.pageOf(currentPage + 1, totalPages)}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={currentPage <= 0}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    {t.previous}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={currentPage >= totalPages - 1}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    {t.next}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <EmptyState
              message={search ? t.noMatch : t.noSubscribers}
            />
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(profile)}
        onOpenChange={(open) => {
          if (!open) setProfile(null);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {profile?.email ?? t.profileActivity}
            </DialogTitle>
            <DialogDescription>{t.timelineDescription}</DialogDescription>
          </DialogHeader>
          {timeline.isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t.loadingTimeline}
            </p>
          ) : timeline.error ? (
            <ErrorState message={timeline.error.message} />
          ) : (
            <div className="grid gap-3">
              {(timeline.data?.timeline ?? []).length ? (
                (timeline.data?.timeline ?? []).map((item, index) => (
                  <div
                    className="grid gap-1 rounded-md border p-3"
                    key={`${item.kind}-${item.at}-${index}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge value={item.kind} />
                      <span className="text-xs text-muted-foreground">
                        {formatDate(item.at)}
                      </span>
                    </div>
                    <p className="text-sm">
                      {timelineLabel(item.kind, item.data, t)}
                    </p>
                  </div>
                ))
              ) : (
                <EmptyState message={t.noActivity} />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? t.editSubscriber : t.addSubscriber}
            </DialogTitle>
            <DialogDescription>
              {editing ? t.editDescription : t.addDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            {formError ? (
              <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {formError}
              </p>
            ) : null}

            <div className="grid gap-2">
              <Label htmlFor="sub-email">{t.emailRequired}</Label>
              <Input
                id="sub-email"
                type="email"
                placeholder="subscriber@example.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="sub-first">{t.firstName}</Label>
                <Input
                  id="sub-first"
                  placeholder="Jane"
                  value={form.first_name}
                  onChange={(e) =>
                    setForm({ ...form, first_name: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="sub-last">{t.lastName}</Label>
                <Input
                  id="sub-last"
                  placeholder="Doe"
                  value={form.last_name}
                  onChange={(e) =>
                    setForm({ ...form, last_name: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="sub-source">{t.source}</Label>
              <Input
                id="sub-source"
                placeholder={t.sourcePlaceholder}
                value={form.subscription_source}
                onChange={(e) =>
                  setForm({ ...form, subscription_source: e.target.value })
                }
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="sub-tags">{t.tags}</Label>
              <Input
                id="sub-tags"
                placeholder={t.tagsPlaceholder}
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">{t.tagsHint}</p>
            </div>

            <div className="flex items-center gap-3">
              <Switch
                id="sub-consent"
                checked={form.subscribed}
                onCheckedChange={(checked) =>
                  setForm({ ...form, subscribed: checked })
                }
              />
              <Label htmlFor="sub-consent" className="cursor-pointer">
                {form.subscribed ? t.subscribed : t.unsubscribed}
              </Label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              {t.cancel}
            </Button>
            <Button
              onClick={save}
              disabled={
                !compatibility.canEdit ||
                createSubscriber.isPending ||
                updateSubscriber.isPending
              }
            >
              {editing ? t.saveChanges : t.addProfile}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
