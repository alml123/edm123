"use client";

import { AlertTriangle, LoaderCircle, RefreshCw } from "lucide-react";

import { Button } from "../../../../components/ui/button";
import { MessagingAdminError } from "../../admin-api";
import { useDocumentLocale } from "../../use-document-locale";

const copy = {
  zh: {
    empty: "暂无记录。",
    loading: "正在加载消息数据",
    loadFailed: "无法加载消息数据。",
    rateLimited: "消息接口触发限流",
    unavailable: "消息服务暂时不可用",
    requestFailed: "消息请求失败",
    request: "请求",
    tryAgain: "重试",
  },
  en: {
    empty: "No records yet.",
    loading: "Loading messaging data",
    loadFailed: "Messaging data could not be loaded.",
    rateLimited: "Messaging is rate limited",
    unavailable: "Messaging is temporarily unavailable",
    requestFailed: "Messaging request failed",
    request: "Request",
    tryAgain: "Try again",
  },
} as const;

export function EmptyState({ message }: { message?: string }) {
  const locale = useDocumentLocale();
  return (
    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
      {message ?? copy[locale].empty}
    </div>
  );
}

export function LoadingState({ label }: { label?: string }) {
  const locale = useDocumentLocale();
  return (
    <div
      aria-live="polite"
      className="flex min-h-32 items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-sm text-muted-foreground"
      role="status"
    >
      <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
      <span>{label ?? copy[locale].loading}…</span>
    </div>
  );
}

export function ErrorState({
  error,
  message,
  onRetry,
}: {
  error?: Error | null;
  message?: string;
  onRetry?: () => void;
}) {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const adminError = error instanceof MessagingAdminError ? error : null;
  const description = message ?? error?.message ?? t.loadFailed;
  const title =
    adminError?.status === 429
      ? t.rateLimited
      : adminError?.status === 503 || adminError?.status === 502
        ? t.unavailable
        : t.requestFailed;

  return (
    <div
      className="grid gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm"
      role="alert"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-destructive"
        />
        <div className="grid gap-1">
          <p className="font-medium text-destructive">{title}</p>
          <p className="text-muted-foreground">{description}</p>
          {adminError?.requestId ? (
            <p className="font-mono text-xs text-muted-foreground">
              {t.request} {adminError.requestId}
            </p>
          ) : null}
        </div>
      </div>
      {onRetry ? (
        <Button className="w-fit" onClick={onRetry} size="sm" variant="outline">
          <RefreshCw aria-hidden="true" className="size-4" />
          {t.tryAgain}
        </Button>
      ) : null}
    </div>
  );
}
