import { Badge } from "../../../../components/ui/badge";
import { cn } from "../../../../lib/utils";
import { useDocumentLocale } from "../../use-document-locale";

const zhLabels: Record<string, string> = {
  active: "有效",
  archived: "已归档",
  bounced: "退信",
  cancelled: "已取消",
  clicked: "已点击",
  complained: "投诉",
  completed: "已完成",
  delivered: "已送达",
  disabled: "已停用",
  draft: "草稿",
  enabled: "已启用",
  failed: "失败",
  live: "运行中",
  manual: "手动",
  opened: "已打开",
  paused: "已暂停",
  pending: "等待中",
  published: "已发布",
  running: "运行中",
  scheduled: "已排期",
  sending: "发送中",
  sent: "已发送",
  skipped: "已跳过",
  subscribed: "已订阅",
  unknown: "未知",
  unsubscribed: "已退订",
};

const tones: Record<string, string> = {
  active:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
  bounced:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300",
  cancelled:
    "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  clicked:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300",
  complained:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300",
  completed:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
  delivered:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
  draft:
    "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  failed:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300",
  manual:
    "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  opened:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300",
  paused:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300",
  running:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300",
  scheduled:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300",
  sending:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300",
  sent: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
  skipped:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300",
  unsubscribed:
    "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

export function StatusBadge({
  dotClassName,
  label: labelOverride,
  value,
}: {
  dotClassName?: string;
  label?: string;
  value: string | boolean | null | undefined;
}) {
  const locale = useDocumentLocale();
  const label =
    value === true
      ? "enabled"
      : value === false
        ? "disabled"
        : String(value ?? "unknown");
  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex items-center gap-1.5 capitalize",
        tones[label] ?? tones[String(value)] ?? "",
      )}
    >
      {dotClassName ? (
        <span className={cn("size-1.5 rounded-full", dotClassName)} />
      ) : null}
      {labelOverride ??
        (locale === "zh" ? zhLabels[label] : undefined) ??
        label.replaceAll("_", " ")}
    </Badge>
  );
}
