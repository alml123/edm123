"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import {
  ImageIcon,
  KeyRound,
  MailCheck,
  PlugZap,
  Settings,
} from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "../../components/admin/empty-state";
import { JsonBlock } from "../../components/admin/json-block";
import { MetricCard } from "../../components/admin/metric-card";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import { Label } from "../../../../components/ui/label";
import { useErmesHost } from "../../../../host";
import { useSettings, useUpdateSettings } from "../../use-admin";

type UiLocale = "zh" | "en";

const copy = {
  zh: {
    title: "运行时",
    description: "发送、Resend 与电商事件的运营就绪状态。",
    resendApi: "Resend API",
    webhookSecret: "Webhook 密钥",
    delivery: "发送",
    publishedItems: "已发布项目",
    mode: "模式",
    unset: "未设置",
    emailIdentity: "邮件身份",
    autoDeliverHint:
      "已启用流程与已排期活动会自动发送。暂停流程或取消活动即可停止发送。",
    fromAddress: "发件地址",
    senderName: "发件人名称",
    emailLogo: "邮件 Logo",
    emailLogoHint:
      "使用公开 HTTPS PNG。显示宽度为 142 px，并以发件人名称作为回退文本。",
    chooseAsset: "选择资源",
    uploading: "上传中…",
    remove: "移除",
    logoAlt: "邮件 Logo 预览",
    noLogoFallback: "未配置 Logo 时，邮件将使用发件人名称。",
    source: "来源",
    loading: "加载中",
    saving: "保存中…",
    saveSettings: "保存设置",
    settingsSaved: "消息设置已保存。",
    couldNotSave: "无法保存设置。",
    couldNotSelectImage: "无法选择图片",
    commerceIntegration: "电商集成",
    incomingEvents: "入站事件",
    commerceCommands: "电商命令",
    appUrl: "App URL",
    lastEvent: "最近事件",
    configured: "已配置",
    notConfigured: "未配置",
    lastCommerceEvent: "最近电商事件",
    noCommerceEvents: "暂无电商事件记录。",
    none: "无",
  },
  en: {
    title: "Runtime",
    description:
      "Operator readiness for delivery, Resend, and commerce events.",
    resendApi: "Resend API",
    webhookSecret: "Webhook Secret",
    delivery: "Delivery",
    publishedItems: "Published items",
    mode: "Mode",
    unset: "unset",
    emailIdentity: "Email Identity",
    autoDeliverHint:
      "Active flows and scheduled campaigns deliver automatically. Pause the flow or cancel the campaign to stop delivery.",
    fromAddress: "From address",
    senderName: "Sender name",
    emailLogo: "Email logo",
    emailLogoHint:
      "Use a public HTTPS PNG. It is displayed at 142 px wide with the sender name as its fallback text.",
    chooseAsset: "Choose asset",
    uploading: "Uploading…",
    remove: "Remove",
    logoAlt: "Email logo preview",
    noLogoFallback:
      "Emails will use the sender name when no logo is configured.",
    source: "Source",
    loading: "Loading",
    saving: "Saving…",
    saveSettings: "Save settings",
    settingsSaved: "Messaging settings saved.",
    couldNotSave: "Could not save settings.",
    couldNotSelectImage: "Could not select an image",
    commerceIntegration: "Commerce Integration",
    incomingEvents: "Incoming events",
    commerceCommands: "Commerce commands",
    appUrl: "App URL",
    lastEvent: "Last event",
    configured: "configured",
    notConfigured: "not configured",
    lastCommerceEvent: "Last Commerce Event",
    noCommerceEvents: "No commerce events recorded.",
    none: "none",
  },
} as const;

function useDocumentLocale(): UiLocale {
  const [locale, setLocale] = useState<UiLocale>("zh");
  useEffect(() => {
    const sync = () => {
      const lang = document.documentElement.lang || "zh-CN";
      setLocale(lang.toLowerCase().startsWith("zh") ? "zh" : "en");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"],
    });
    return () => observer.disconnect();
  }, []);
  return locale;
}

export default function RuntimePage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const data = settings.data;
  const lastEvent = data?.commerce_handshake.last_event;
  const runtime = data?.runtime;
  const runtimeDraft = {
    email_from: runtime?.email_from ?? "",
    email_logo_url: runtime?.email_logo_url ?? "",
    email_sender_name: runtime?.email_sender_name ?? "",
  };
  const [draftOverride, setDraftOverride] = useState<
    typeof runtimeDraft | null
  >(null);
  const host = useErmesHost();
  const [logoPending, setLogoPending] = useState(false);
  const draft = draftOverride ?? runtimeDraft;

  const save = async () => {
    try {
      await updateSettings.mutateAsync(draft);
      setDraftOverride(null);
      toast.success(t.settingsSaved);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.couldNotSave,
      );
    }
  };

  const chooseLogo = async () => {
    setLogoPending(true);
    try {
      const url = await host.pickImage?.();
      if (url)
        setDraftOverride((current) => ({
          ...(current ?? runtimeDraft),
          email_logo_url: url,
        }));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.couldNotSelectImage,
      );
    } finally {
      setLogoPending(false);
    }
  };

  return (
    <div className="grid gap-6">
      <PageHeader title={t.title} description={t.description} />

      {settings.error ? (
        <ErrorState
          error={settings.error}
          onRetry={() => void settings.refetch()}
        />
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={<MailCheck className="size-4 text-muted-foreground" />}
          label={t.resendApi}
          value={
            <StatusBadge value={data?.env.resend_api_key_configured ?? false} />
          }
        />
        <MetricCard
          icon={<KeyRound className="size-4 text-muted-foreground" />}
          label={t.webhookSecret}
          value={
            <StatusBadge
              value={data?.env.resend_webhook_secret_configured ?? false}
            />
          }
        />
        <MetricCard
          icon={<PlugZap className="size-4 text-muted-foreground" />}
          label={t.delivery}
          value={t.publishedItems}
        />
        <MetricCard
          icon={<Settings className="size-4 text-muted-foreground" />}
          label={t.mode}
          value={data?.env.commerce_mode ?? t.unset}
        />
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>{t.emailIdentity}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <p className="text-xs text-muted-foreground">{t.autoDeliverHint}</p>
            <RuntimeField
              label={t.fromAddress}
              onChange={(value) =>
                setDraftOverride((current) => ({
                  ...(current ?? runtimeDraft),
                  email_from: value,
                }))
              }
              value={draft.email_from}
            />
            <RuntimeField
              label={t.senderName}
              onChange={(value) =>
                setDraftOverride((current) => ({
                  ...(current ?? runtimeDraft),
                  email_sender_name: value,
                }))
              }
              value={draft.email_sender_name}
            />
            <div className="grid gap-2">
              <div>
                <Label htmlFor="messaging-email-logo-url">{t.emailLogo}</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t.emailLogoHint}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="messaging-email-logo-url"
                  onChange={(event) =>
                    setDraftOverride((current) => ({
                      ...(current ?? runtimeDraft),
                      email_logo_url: event.target.value,
                    }))
                  }
                  placeholder="https://cdn.example.com/logo.png"
                  type="url"
                  value={draft.email_logo_url}
                />
                <Button
                  disabled={logoPending || !host.pickImage}
                  onClick={() => void chooseLogo()}
                  type="button"
                  variant="outline"
                >
                  <ImageIcon className="size-4" />
                  {logoPending ? t.uploading : t.chooseAsset}
                </Button>
                {draft.email_logo_url ? (
                  <Button
                    onClick={() =>
                      setDraftOverride((current) => ({
                        ...(current ?? runtimeDraft),
                        email_logo_url: "",
                      }))
                    }
                    type="button"
                    variant="ghost"
                  >
                    {t.remove}
                  </Button>
                ) : null}
              </div>
              {draft.email_logo_url ? (
                <div className="flex min-h-24 items-center justify-center rounded-md border bg-white p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    alt={t.logoAlt}
                    className="h-auto max-h-16 w-auto max-w-full"
                    src={draft.email_logo_url}
                  />
                </div>
              ) : (
                <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                  {t.noLogoFallback}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {t.source}: {runtime?.source ?? t.loading}
              </p>
              <Button
                disabled={updateSettings.isPending}
                onClick={() => void save()}
                size="sm"
              >
                {updateSettings.isPending ? t.saving : t.saveSettings}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>{t.commerceIntegration}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <SettingRow
              label={t.mode}
              value={data?.env.commerce_mode ?? t.unset}
            />
            <SettingRow
              label={t.incomingEvents}
              value={
                data?.env.commerce_event_secret_configured
                  ? t.configured
                  : t.notConfigured
              }
            />
            <SettingRow
              label={t.commerceCommands}
              value={
                data?.env.commerce_command_configured
                  ? t.configured
                  : t.notConfigured
              }
            />
            <SettingRow
              label={t.appUrl}
              value={data?.env.app_url ?? t.unset}
            />
            <SettingRow
              label={t.lastEvent}
              value={formatRecordDate(lastEvent?.received_at, t.none)}
            />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4">
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>{t.lastCommerceEvent}</CardTitle>
          </CardHeader>
          <CardContent>
            {lastEvent ? (
              <JsonBlock value={lastEvent} />
            ) : (
              <EmptyState message={t.noCommerceEvents} />
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function RuntimeField({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const id = `messaging-${label.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      />
    </div>
  );
}

function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b pb-3 last:border-0 last:pb-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="max-w-96 truncate font-medium">{value}</span>
    </div>
  );
}

function formatRecordDate(value: unknown, fallback: string) {
  return typeof value === "string" || value instanceof Date
    ? format(new Date(value), "yyyy-MM-dd HH:mm:ss")
    : fallback;
}
