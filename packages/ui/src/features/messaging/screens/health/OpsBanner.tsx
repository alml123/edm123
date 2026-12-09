"use client";

import { AlertTriangle, PauseCircle } from "lucide-react";

import { useDocumentLocale } from "../../use-document-locale";
import { useOpsHealth, WORKER_STALE_MS } from "./HealthPage";

const copy = {
  zh: {
    allPaused: "全部发送已暂停",
    storePaused: (names: string) => `已暂停发送：${names}`,
    workerDown: "后台 Worker 离线，邮件不会发出",
    migrations: (n: number) => `${n} 个数据库迁移未执行`,
    critical: (n: number) => `${n} 个严重告警`,
    open: "查看系统健康",
  },
  en: {
    allPaused: "All sending is paused",
    storePaused: (names: string) => `Sending paused: ${names}`,
    workerDown: "Worker is offline, email is not going out",
    migrations: (n: number) => `${n} database migration(s) pending`,
    critical: (n: number) => `${n} critical alert(s)`,
    open: "Open system health",
  },
} as const;

/** Thin, always-visible strip when sending is paused or something is broken. */
export default function OpsBanner() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const health = useOpsHealth(60_000);
  const data = health.data;
  if (!data) return null;
  const messages: { text: string; tone: "red" | "amber" }[] = [];
  if (data.global_pause.paused)
    messages.push({ text: t.allPaused, tone: "red" });
  const pausedStores = data.stores.filter((store) => store.paused);
  if (pausedStores.length && !data.global_pause.paused)
    messages.push({
      text: t.storePaused(pausedStores.map((store) => store.name).join("、")),
      tone: "amber",
    });
  const worker = data.heartbeats.find((row) => row.service === "worker");
  if (
    worker &&
    Date.now() - new Date(worker.last_seen_at).getTime() > WORKER_STALE_MS
  )
    messages.push({ text: t.workerDown, tone: "red" });
  if (data.migrations.pending.length)
    messages.push({
      text: t.migrations(data.migrations.pending.length),
      tone: "red",
    });
  const critical = data.alerts.filter(
    (alert) => !alert.resolved_at && alert.severity === "critical",
  );
  if (critical.length)
    messages.push({ text: t.critical(critical.length), tone: "red" });
  if (!messages.length) return null;
  const red = messages.some((message) => message.tone === "red");
  return (
    <a
      href="/messaging/health"
      role="status"
      className={
        red
          ? "mb-4 flex items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 no-underline dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
          : "mb-4 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 no-underline dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      }
    >
      {data.global_pause.paused || pausedStores.length ? (
        <PauseCircle className="size-4 shrink-0" />
      ) : (
        <AlertTriangle className="size-4 shrink-0" />
      )}
      <span className="flex-1">
        {messages.map((message) => message.text).join(" · ")}
      </span>
      <span className="text-xs underline">{t.open} →</span>
    </a>
  );
}
