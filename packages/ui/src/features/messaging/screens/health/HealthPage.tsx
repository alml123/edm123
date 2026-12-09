"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  Activity,
  AlertTriangle,
  Database,
  GitCommit,
  Layers,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Server,
} from "lucide-react";
import { toast } from "sonner";

import { adminFetch, jsonBody } from "../../admin-api";
import { ErrorState } from "../../components/admin/empty-state";
import { MetricCard } from "../../components/admin/metric-card";
import { PageHeader } from "../../components/admin/page-header";
import { Badge } from "../../../../components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import { cn } from "../../../../lib/utils";
import { useDocumentLocale } from "../../use-document-locale";

export interface OpsStoreHealth {
  store_id: string;
  name: string;
  delivery_enabled: boolean;
  paused: boolean;
  paused_at: string | null;
  paused_by: string | null;
  reason: string | null;
  daily_cap: number;
  daily_cap_explicit: boolean;
  sent_24h_counter: number;
  sent_24h: number;
  bounced_24h: number;
  complained_24h: number;
  failed_deliveries_24h: number;
  failed_flow_runs_24h: number;
  active_campaigns: number;
}

export interface OpsAlert {
  key: string;
  severity: "info" | "warning" | "critical";
  store_id: string | null;
  title: string;
  detail: string | null;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
}

export interface OpsHealth {
  generated_at: string;
  web: { version: string | null; started_at: string };
  heartbeats: {
    service: string;
    version: string | null;
    started_at: string | null;
    last_seen_at: string;
  }[];
  migrations: {
    expected: number;
    applied: number;
    latest_expected: string | null;
    latest_applied: string | null;
    pending: string[];
    error?: string;
  };
  queues:
    | {
        name: string;
        ready: number;
        delayed: number;
        active: number;
        failed_24h: number;
        oldest_ready_at: string | null;
      }[]
    | null;
  failed_jobs: {
    name: string;
    completed_on: string;
    retry_count: number;
    output: string;
  }[];
  stores: OpsStoreHealth[];
  recent_failures: {
    updated_at: string;
    recipient_email: string;
    message_kind: string;
    attempt_count: number;
    last_error: string;
    store_id: string | null;
    source_name: string | null;
  }[];
  alerts: OpsAlert[];
  global_pause: {
    paused: boolean;
    paused_at: string | null;
    paused_by: string | null;
    reason: string | null;
  };
}

export const WORKER_STALE_MS = 3 * 60_000;
const QUEUE_LAG_WARN_MS = 15 * 60_000;

export function useOpsHealth(refetchInterval = 30_000) {
  return useQuery({
    queryFn: () => adminFetch<OpsHealth>("ops/health"),
    queryKey: ["messaging", "ops", "health"],
    refetchInterval,
  });
}

const copy = {
  zh: {
    title: "系统健康",
    description:
      "部署版本、后台任务、队列积压、发送失败与告警。出现异常时可以在这里一键暂停发送。",
    refresh: "刷新",
    updated: "更新于",
    webVersion: "网站版本",
    worker: "后台 Worker",
    workerOnline: "在线",
    workerOffline: "离线",
    workerNever: "从未上报",
    versionMismatch: "版本与网站不一致",
    lastSeen: "最近心跳",
    migrations: "数据库迁移",
    migrationsOk: "已是最新",
    migrationsPending: "待执行",
    queue: "队列积压",
    queueReady: "待处理",
    oldest: "最久等待",
    sendControl: "发送控制",
    sendControlHint:
      "暂停后所有邮件（流程与活动）都会保留在队列中，不会丢失；恢复后自动继续发送。测试邮件不受影响。",
    pauseAll: "暂停全部发送",
    resumeAll: "恢复全部发送",
    allPaused: "全部发送已暂停",
    store: "店铺",
    status: "状态",
    sending: "发送中",
    paused: "已暂停",
    deliveryOff: "未启用投递",
    sent24h: "24 小时营销发送 / 上限",
    bounce: "退信",
    complaints: "投诉",
    failures: "失败",
    actions: "操作",
    pause: "暂停",
    resume: "恢复",
    cap: "上限",
    capAuto: "自动",
    capHint:
      "滚动 24 小时内的营销邮件上限，超出后会延后发送而不是丢弃。留空 = 自动（订阅人数 × 1.5，至少 1000）。",
    save: "保存",
    alerts: "告警",
    noAlerts: "目前没有告警。",
    resolved: "已恢复",
    open: "进行中",
    since: "开始于",
    queues: "队列",
    queueName: "队列",
    delayed: "延后",
    active: "处理中",
    failed24h: "24h 失败",
    failuresTitle: "最近发送失败（7 天）",
    noFailures: "没有发送失败。",
    time: "时间",
    source: "来源",
    recipient: "收件人",
    error: "错误",
    failedJobs: "失败的后台任务（24h）",
    noFailedJobs: "没有失败的后台任务。",
    pauseTitle: "暂停发送",
    pauseStoreDesc: (name: string) =>
      `暂停「${name}」的所有邮件发送。积压的邮件会保留，恢复后继续发送。`,
    pauseAllDesc:
      "立即暂停所有店铺的所有邮件发送。积压的邮件会保留，恢复后继续发送。",
    reason: "原因（可选）",
    confirmPause: "确认暂停",
    resumeTitle: "恢复发送",
    resumeDesc:
      "恢复后，暂停期间积压的邮件会在几分钟内陆续发出。确认问题已解决再恢复。",
    confirmResume: "确认恢复",
    cancel: "取消",
    done: "已更新",
    failed: "操作失败",
    unavailable: "不可用",
    none: "—",
    by: "操作人",
  },
  en: {
    title: "System health",
    description:
      "Deploy version, worker, queue backlog, send failures and alerts. Pause sending here in one click if something looks wrong.",
    refresh: "Refresh",
    updated: "Updated",
    webVersion: "Web version",
    worker: "Worker",
    workerOnline: "Online",
    workerOffline: "Offline",
    workerNever: "Never reported",
    versionMismatch: "Version differs from web",
    lastSeen: "Last heartbeat",
    migrations: "Database migrations",
    migrationsOk: "Up to date",
    migrationsPending: "Pending",
    queue: "Queue backlog",
    queueReady: "ready",
    oldest: "Oldest wait",
    sendControl: "Send control",
    sendControlHint:
      "While paused, every email (flows and campaigns) stays queued, nothing is dropped, and sending resumes automatically when you unpause. Test emails still work.",
    pauseAll: "Pause all sending",
    resumeAll: "Resume all sending",
    allPaused: "All sending is paused",
    store: "Store",
    status: "Status",
    sending: "Sending",
    paused: "Paused",
    deliveryOff: "Delivery off",
    sent24h: "24h marketing sends / cap",
    bounce: "Bounce",
    complaints: "Complaints",
    failures: "Failed",
    actions: "Actions",
    pause: "Pause",
    resume: "Resume",
    cap: "Cap",
    capAuto: "auto",
    capHint:
      "Rolling 24h marketing cap. Sends over the cap are delayed, never dropped. Empty = automatic (1.5 x subscribers, at least 1000).",
    save: "Save",
    alerts: "Alerts",
    noAlerts: "No alerts right now.",
    resolved: "Resolved",
    open: "Open",
    since: "Since",
    queues: "Queues",
    queueName: "Queue",
    delayed: "Delayed",
    active: "Active",
    failed24h: "Failed 24h",
    failuresTitle: "Recent send failures (7 days)",
    noFailures: "No send failures.",
    time: "Time",
    source: "Source",
    recipient: "Recipient",
    error: "Error",
    failedJobs: "Failed background jobs (24h)",
    noFailedJobs: "No failed background jobs.",
    pauseTitle: "Pause sending",
    pauseStoreDesc: (name: string) =>
      `Pause all email sending for "${name}". Queued email is kept and continues after you resume.`,
    pauseAllDesc:
      "Immediately pause all email sending for every store. Queued email is kept and continues after you resume.",
    reason: "Reason (optional)",
    confirmPause: "Pause now",
    resumeTitle: "Resume sending",
    resumeDesc:
      "Email held during the pause will go out over the next few minutes. Resume only once the problem is fixed.",
    confirmResume: "Resume",
    cancel: "Cancel",
    done: "Updated",
    failed: "Action failed",
    unavailable: "unavailable",
    none: "—",
    by: "by",
  },
} as const;

type PauseTarget = { storeId: string | null; name: string; paused: boolean };

export default function HealthPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const health = useOpsHealth();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<PauseTarget | null>(null);
  const [reason, setReason] = useState("");
  const [capDrafts, setCapDrafts] = useState<Record<string, string>>({});
  const data = health.data;

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["messaging", "ops"] });

  const pause = useMutation({
    mutationFn: (input: PauseTarget & { reason: string }) =>
      adminFetch("ops/pause", {
        ...jsonBody(
          input.storeId
            ? {
                paused: input.paused,
                reason: input.reason || null,
                store_id: input.storeId,
              }
            : {
                paused: input.paused,
                reason: input.reason || null,
                scope: "all",
              },
        ),
      }),
    onSuccess: invalidate,
  });
  const saveCap = useMutation({
    mutationFn: (input: { storeId: string; cap: string }) =>
      adminFetch(
        "ops/cap",
        jsonBody({
          daily_cap: input.cap.trim() ? Number(input.cap) : null,
          store_id: input.storeId,
        }),
      ),
    onSuccess: invalidate,
  });

  async function confirmTarget() {
    if (!target) return;
    try {
      await pause.mutateAsync({ ...target, reason });
      toast.success(t.done);
      setTarget(null);
      setReason("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.failed);
    }
  }

  async function submitCap(storeId: string) {
    try {
      await saveCap.mutateAsync({ cap: capDrafts[storeId] ?? "", storeId });
      setCapDrafts((current) => {
        const next = { ...current };
        delete next[storeId];
        return next;
      });
      toast.success(t.done);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.failed);
    }
  }

  const worker = data?.heartbeats.find((row) => row.service === "worker");
  const workerAge = worker
    ? Date.now() - new Date(worker.last_seen_at).getTime()
    : Infinity;
  const workerOnline = workerAge < WORKER_STALE_MS;
  const versionMismatch = Boolean(
    worker?.version && data?.web.version && worker.version !== data.web.version,
  );
  const readyTotal = (data?.queues ?? []).reduce((n, q) => n + q.ready, 0);
  const oldestReady = (data?.queues ?? [])
    .map((q) => q.oldest_ready_at)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  const oldestMs = oldestReady
    ? Date.now() - new Date(oldestReady).getTime()
    : 0;
  const storeName = (id: string | null) =>
    data?.stores.find((s) => s.store_id === id)?.name ?? id ?? t.none;

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <>
            {data ? (
              <span className="text-xs text-muted-foreground">
                {t.updated} {format(new Date(data.generated_at), "HH:mm:ss")}
              </span>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void health.refetch()}
              disabled={health.isFetching}
            >
              <RefreshCw
                className={cn("size-4", health.isFetching && "animate-spin")}
              />
              {t.refresh}
            </Button>
          </>
        }
      />

      {health.error ? (
        <ErrorState
          error={health.error}
          onRetry={() => void health.refetch()}
        />
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={<GitCommit className="size-4 text-muted-foreground" />}
          label={t.webVersion}
          value={
            <span className="font-mono text-lg">
              {data?.web.version ?? t.unavailable}
            </span>
          }
          detail={
            data
              ? `${formatDistanceToNowStrict(new Date(data.web.started_at))}`
              : null
          }
        />
        <MetricCard
          icon={<Server className="size-4 text-muted-foreground" />}
          label={t.worker}
          value={
            <Tone tone={workerOnline ? "ok" : "bad"}>
              {worker
                ? workerOnline
                  ? t.workerOnline
                  : t.workerOffline
                : t.workerNever}
            </Tone>
          }
          detail={
            worker ? (
              <span>
                <span className="font-mono">{worker.version ?? "?"}</span> ·{" "}
                {t.lastSeen}{" "}
                {formatDistanceToNowStrict(new Date(worker.last_seen_at))}
                {versionMismatch ? (
                  <span className="text-amber-600"> · {t.versionMismatch}</span>
                ) : null}
              </span>
            ) : null
          }
        />
        <MetricCard
          icon={<Database className="size-4 text-muted-foreground" />}
          label={t.migrations}
          value={
            data ? (
              <Tone
                tone={
                  data.migrations.pending.length || data.migrations.error
                    ? "bad"
                    : "ok"
                }
              >
                {data.migrations.applied}/{data.migrations.expected}
              </Tone>
            ) : (
              "…"
            )
          }
          detail={
            data
              ? data.migrations.error
                ? data.migrations.error
                : data.migrations.pending.length
                  ? `${t.migrationsPending}: ${data.migrations.pending.join(", ")}`
                  : `${t.migrationsOk} · ${data.migrations.latest_applied ?? ""}`
              : null
          }
        />
        <MetricCard
          icon={<Layers className="size-4 text-muted-foreground" />}
          label={t.queue}
          value={
            data?.queues ? (
              <Tone tone={oldestMs >= QUEUE_LAG_WARN_MS ? "bad" : "ok"}>
                {readyTotal} {t.queueReady}
              </Tone>
            ) : (
              t.unavailable
            )
          }
          detail={
            oldestReady
              ? `${t.oldest} ${formatDistanceToNowStrict(new Date(oldestReady))}`
              : null
          }
        />
      </section>

      <Card className="rounded-lg">
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="grid gap-1">
            <CardTitle>{t.sendControl}</CardTitle>
            <p className="max-w-3xl text-xs text-muted-foreground">
              {t.sendControlHint}
            </p>
          </div>
          {data ? (
            data.global_pause.paused ? (
              <Button
                size="sm"
                onClick={() =>
                  setTarget({ name: "*", paused: false, storeId: null })
                }
              >
                <PlayCircle className="size-4" />
                {t.resumeAll}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="destructive"
                onClick={() =>
                  setTarget({ name: "*", paused: true, storeId: null })
                }
              >
                <PauseCircle className="size-4" />
                {t.pauseAll}
              </Button>
            )
          ) : null}
        </CardHeader>
        <CardContent className="grid gap-3">
          {data?.global_pause.paused ? (
            <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <strong>{t.allPaused}</strong>
              {data.global_pause.paused_at
                ? ` · ${format(new Date(data.global_pause.paused_at), "yyyy-MM-dd HH:mm")}`
                : ""}
              {data.global_pause.paused_by
                ? ` · ${t.by} ${data.global_pause.paused_by}`
                : ""}
              {data.global_pause.reason ? ` · ${data.global_pause.reason}` : ""}
            </div>
          ) : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.store}</TableHead>
                <TableHead>{t.status}</TableHead>
                <TableHead>{t.sent24h}</TableHead>
                <TableHead>{t.bounce}</TableHead>
                <TableHead>{t.complaints}</TableHead>
                <TableHead>{t.failures}</TableHead>
                <TableHead>{t.cap}</TableHead>
                <TableHead className="text-right">{t.actions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.stores ?? []).map((store) => {
                const usage = store.daily_cap
                  ? Math.min(1, store.sent_24h_counter / store.daily_cap)
                  : 0;
                const bounceRate = store.sent_24h
                  ? store.bounced_24h / store.sent_24h
                  : 0;
                return (
                  <TableRow key={store.store_id}>
                    <TableCell className="font-medium">{store.name}</TableCell>
                    <TableCell>
                      {store.paused || data?.global_pause.paused ? (
                        <Badge
                          variant="outline"
                          className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                          title={
                            store.reason
                              ? `${store.reason} · ${store.paused_by ?? ""}`
                              : (store.paused_by ?? undefined)
                          }
                        >
                          {t.paused}
                        </Badge>
                      ) : store.delivery_enabled ? (
                        <Badge
                          variant="outline"
                          className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                        >
                          {t.sending}
                        </Badge>
                      ) : (
                        <Badge variant="outline">{t.deliveryOff}</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="grid min-w-36 gap-1">
                        <span className="tabular-nums">
                          {store.sent_24h_counter.toLocaleString()} /{" "}
                          {store.daily_cap.toLocaleString()}
                        </span>
                        <div className="h-1.5 w-full rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-1.5 rounded-full",
                              usage >= 1
                                ? "bg-red-500"
                                : usage >= 0.8
                                  ? "bg-amber-500"
                                  : "bg-emerald-500",
                            )}
                            style={{ width: `${Math.round(usage * 100)}%` }}
                          />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell
                      className={cn(
                        "tabular-nums",
                        bounceRate >= 0.05 && store.sent_24h >= 100
                          ? "text-red-600"
                          : "",
                      )}
                    >
                      {store.bounced_24h}
                      {store.sent_24h
                        ? ` (${(bounceRate * 100).toFixed(1)}%)`
                        : ""}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "tabular-nums",
                        store.complained_24h > 0 ? "text-red-600" : "",
                      )}
                    >
                      {store.complained_24h}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "tabular-nums",
                        store.failed_deliveries_24h + store.failed_flow_runs_24h
                          ? "text-red-600"
                          : "",
                      )}
                    >
                      {store.failed_deliveries_24h + store.failed_flow_runs_24h}
                    </TableCell>
                    <TableCell>
                      <form
                        className="flex items-center gap-1"
                        title={t.capHint}
                        onSubmit={(event) => {
                          event.preventDefault();
                          void submitCap(store.store_id);
                        }}
                      >
                        <Input
                          aria-label={`${t.cap} ${store.name}`}
                          className="h-8 w-24"
                          inputMode="numeric"
                          placeholder={
                            store.daily_cap_explicit
                              ? String(store.daily_cap)
                              : `${t.capAuto} ${store.daily_cap}`
                          }
                          value={
                            capDrafts[store.store_id] ??
                            (store.daily_cap_explicit
                              ? String(store.daily_cap)
                              : "")
                          }
                          onChange={(event) =>
                            setCapDrafts((current) => ({
                              ...current,
                              [store.store_id]: event.target.value.replace(
                                /[^0-9]/g,
                                "",
                              ),
                            }))
                          }
                        />
                        {capDrafts[store.store_id] !== undefined ? (
                          <Button
                            size="sm"
                            type="submit"
                            variant="outline"
                            disabled={saveCap.isPending}
                          >
                            {t.save}
                          </Button>
                        ) : null}
                      </form>
                    </TableCell>
                    <TableCell className="text-right">
                      {store.paused ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setTarget({
                              name: store.name,
                              paused: false,
                              storeId: store.store_id,
                            })
                          }
                        >
                          <PlayCircle className="size-4" />
                          {t.resume}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                          onClick={() =>
                            setTarget({
                              name: store.name,
                              paused: true,
                              storeId: store.store_id,
                            })
                          }
                        >
                          <PauseCircle className="size-4" />
                          {t.pause}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="text-xs text-muted-foreground">{t.capHint}</p>
        </CardContent>
      </Card>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="size-4" />
            {t.alerts}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2">
          {data && data.alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.noAlerts}</p>
          ) : null}
          {(data?.alerts ?? []).map((alert) => (
            <div
              key={alert.key}
              className={cn(
                "grid gap-1 rounded-md border p-3 text-sm",
                alert.resolved_at
                  ? "opacity-60"
                  : alert.severity === "critical"
                    ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40"
                    : "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    alert.severity === "critical" && !alert.resolved_at
                      ? "destructive"
                      : "outline"
                  }
                >
                  {alert.severity}
                </Badge>
                <strong>{alert.title}</strong>
                <span className="text-xs text-muted-foreground">
                  {alert.resolved_at ? t.resolved : t.open} · {t.since}{" "}
                  {format(new Date(alert.first_seen_at), "MM-dd HH:mm")}
                </span>
              </div>
              {alert.detail ? (
                <span className="text-muted-foreground">{alert.detail}</span>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="size-4" />
              {t.queues}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.queueName}</TableHead>
                  <TableHead className="text-right">{t.queueReady}</TableHead>
                  <TableHead className="text-right">{t.delayed}</TableHead>
                  <TableHead className="text-right">{t.active}</TableHead>
                  <TableHead className="text-right">{t.failed24h}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.queues ?? []).map((q) => (
                  <TableRow key={q.name}>
                    <TableCell className="font-mono text-xs">
                      {q.name}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {q.ready}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {q.delayed}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {q.active}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right tabular-nums",
                        q.failed_24h ? "text-red-600" : "",
                      )}
                    >
                      {q.failed_24h}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>{t.failedJobs}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {data && data.failed_jobs.length === 0 ? (
              <p className="text-muted-foreground">{t.noFailedJobs}</p>
            ) : null}
            {(data?.failed_jobs ?? []).map((job, index) => (
              <div key={index} className="grid gap-1 rounded-md border p-2">
                <span className="font-mono text-xs">
                  {job.name} ·{" "}
                  {format(new Date(job.completed_on), "MM-dd HH:mm")}
                </span>
                <span className="line-clamp-2 break-all text-xs text-muted-foreground">
                  {job.output}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      <Card className="rounded-lg">
        <CardHeader>
          <CardTitle>{t.failuresTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          {data && data.recent_failures.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.noFailures}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.time}</TableHead>
                  <TableHead>{t.store}</TableHead>
                  <TableHead>{t.source}</TableHead>
                  <TableHead>{t.recipient}</TableHead>
                  <TableHead>{t.error}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.recent_failures ?? []).map((row, index) => (
                  <TableRow key={index}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {format(new Date(row.updated_at), "MM-dd HH:mm")}
                    </TableCell>
                    <TableCell className="text-xs">
                      {storeName(row.store_id)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {row.source_name ?? t.none}
                    </TableCell>
                    <TableCell className="text-xs">
                      {row.recipient_email}
                    </TableCell>
                    <TableCell className="max-w-96 truncate text-xs text-muted-foreground">
                      {row.last_error}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) {
            setTarget(null);
            setReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {target?.paused ? t.pauseTitle : t.resumeTitle}
            </DialogTitle>
            <DialogDescription>
              {target?.paused
                ? target.storeId
                  ? t.pauseStoreDesc(target.name)
                  : t.pauseAllDesc
                : t.resumeDesc}
            </DialogDescription>
          </DialogHeader>
          {target?.paused ? (
            <div className="grid gap-1.5">
              <Label htmlFor="ops-pause-reason">{t.reason}</Label>
              <Input
                id="ops-pause-reason"
                value={reason}
                maxLength={300}
                onChange={(event) => setReason(event.target.value)}
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              {t.cancel}
            </Button>
            <Button
              variant={target?.paused ? "destructive" : "default"}
              disabled={pause.isPending}
              onClick={() => void confirmTarget()}
            >
              {target?.paused ? t.confirmPause : t.confirmResume}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Tone({ children, tone }: { children: ReactNode; tone: "ok" | "bad" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2",
        tone === "ok" ? "text-emerald-600" : "text-red-600",
      )}
    >
      <span
        className={cn(
          "size-2 rounded-full",
          tone === "ok" ? "bg-emerald-500" : "bg-red-500",
        )}
      />
      {children}
    </span>
  );
}
