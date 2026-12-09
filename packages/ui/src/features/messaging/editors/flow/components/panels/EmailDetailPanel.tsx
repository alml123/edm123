"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FlaskConical, Monitor, Smartphone } from "lucide-react";
import { toast } from "sonner";

import { Button } from "../../../../../../components/ui/button";
import { Input } from "../../../../../../components/ui/input";
import { Label } from "../../../../../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../../../../components/ui/select";
import { Switch } from "../../../../../../components/ui/switch";
import { adminFetch, jsonBody } from "../../../../admin-api";
import type { TemplatePreview } from "../../../../admin-types";
import { HtmlPreview } from "../../../../components/admin/html-preview";
import { useFlowDeliveryHistory } from "../../../../use-admin";
import { useStoreScope } from "../../../../store-scope";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../../../components/ui/table";

import { useFlowT } from "../../flow-i18n";
type EmailVariant = {
  template_id: string;
  subject_override?: string;
};

export interface EmailDetailData {
  template_id: string;
  // Step name (internal reference)
  name?: string;
  // Status per step
  step_status?: "live" | "disabled";
  // Subject/sender overrides
  subject_override?: string;
  preview_text_override?: string;
  sender_name_override?: string;
  sender_email_override?: string;
  // Smart sending
  skip_recently_emailed?: boolean;
  skip_recently_emailed_hours?: number;
  skip_if_event_types_since_start?: string[];
  skip_if_event_types_since_start_order_scoped?: boolean;
  // UTM tracking
  enable_utm?: boolean;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  // A/B testing
  ab_test_enabled?: boolean;
  ab_test_flag?: string;
  ab_variants?: Record<string, EmailVariant>;
  // Templates list (passed from parent)
  templates?: Array<{ id: string; name: string }>;
}

interface EmailDetailPanelProps {
  data: EmailDetailData;
  templates: Array<{ id: string; name: string }>;
  onChange: (updates: Partial<EmailDetailData>) => void;
  flowId?: string;
}

interface TemplateDetails {
  subject?: string;
  preview_text?: string;
  html_content?: string;
}

interface StepAnalytics {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  skipped: number;
  open_rate: number;
  click_rate: number;
  attributed_orders?: number;
  attributed_revenue?: number;
}

interface FlowConversionAnalytics {
  attributed_orders: number;
  attributed_revenue: number;
}

export function EmailDetailPanel({
  data,
  templates,
  onChange,
  flowId,
}: EmailDetailPanelProps) {
  const t = useFlowT();
  const { storeId } = useStoreScope();
  const [templateDetailsResult, setTemplateDetailsResult] = useState<{
    templateId: string;
    details: TemplateDetails | null;
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">(
    "desktop",
  );
  const [showSubjectEdit, setShowSubjectEdit] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testPending, setTestPending] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);
  const testRequestInFlight = useRef(false);
  const [analyticsResult, setAnalyticsResult] = useState<{
    flowId: string;
    templateId: string;
    analytics: StepAnalytics | null;
    conversion: FlowConversionAnalytics | null;
  } | null>(null);

  const selectedTemplate = templates?.find((t) => t.id === data.template_id);
  const templateDetails =
    templateDetailsResult?.templateId === data.template_id
      ? templateDetailsResult.details
      : null;
  const analytics =
    analyticsResult &&
    analyticsResult.flowId === flowId &&
    analyticsResult.templateId === data.template_id
      ? analyticsResult.analytics
      : null;
  const deliveryHistory = useFlowDeliveryHistory(flowId, {
    limit: 50,
    templateId: data.template_id || undefined,
  });
  const conversion =
    analyticsResult && analyticsResult.flowId === flowId
      ? analyticsResult.conversion
      : null;
  const templatePreview = useQuery({
    enabled: Boolean(data.template_id),
    queryFn: () =>
      adminFetch<TemplatePreview>(
        `email-templates/${encodeURIComponent(data.template_id)}/preview`,
        jsonBody({
          context: {
            subject_override: data.subject_override || undefined,
            preview_text_override: data.preview_text_override || undefined,
          },
        }),
      ),
    queryKey: [
      "messaging",
      "email-template-preview",
      data.template_id,
      data.subject_override ?? "",
      data.preview_text_override ?? "",
    ],
    staleTime: 30_000,
  });
  const previewHtml = templatePreview.data?.preview.html ?? "";
  const previewSubject =
    data.subject_override ||
    templatePreview.data?.preview.subject ||
    templateDetails?.subject ||
    "";
  const abVariants: Record<string, EmailVariant> = data.ab_variants ?? {
    a: { template_id: data.template_id || "" },
    b: { template_id: "" },
  };
  const variantEntries = ["a", "b"].map(
    (key) => [key, abVariants[key] ?? { template_id: "" }] as const,
  );
  const excludedEventTypes = data.skip_if_event_types_since_start ?? [];

  const toggleExcludedEvent = (eventType: string, checked: boolean) => {
    onChange({
      skip_if_event_types_since_start: checked
        ? Array.from(new Set([...excludedEventTypes, eventType]))
        : excludedEventTypes.filter((value) => value !== eventType),
    });
  };

  async function sendTest() {
    if (testRequestInFlight.current) return;
    if (!data.template_id) {
      const text = t("Select a template on this step first");
      setTestStatus({ tone: "err", text });
      toast.error(text);
      return;
    }
    const email = testEmail.trim();
    if (!email) {
      const text = t("Enter a recipient email");
      setTestStatus({ tone: "err", text });
      toast.error(text);
      return;
    }
    testRequestInFlight.current = true;
    setTestPending(true);
    setTestStatus(null);
    try {
      const result = await adminFetch<{
        dry_run?: boolean;
        message?: string;
      }>(
        `email-templates/${encodeURIComponent(data.template_id)}/send-test`,
        jsonBody({
          email,
          request_id: crypto.randomUUID(),
          context: {
            subject_override: data.subject_override || undefined,
            preview_text_override: data.preview_text_override || undefined,
          },
          ...(storeId ? { store_id: storeId } : {}),
        }),
      );
      const text =
        result.message ??
        (result.dry_run
          ? t("Dry-run test rendered")
          : t("Test sent to {email}", { email }));
      setTestStatus({ tone: "ok", text });
      toast.success(text);
    } catch (error) {
      const text =
        error instanceof Error ? error.message : t("Test send failed");
      setTestStatus({ tone: "err", text });
      toast.error(text);
    } finally {
      testRequestInFlight.current = false;
      setTestPending(false);
    }
  }

  const setAbTestEnabled = (checked: boolean) => {
    onChange({
      ab_test_enabled: checked,
      ab_test_flag: data.ab_test_flag || "email-template-test",
      ab_variants: checked ? abVariants : data.ab_variants,
    });
  };

  const updateAbVariant = (key: string, updates: Partial<EmailVariant>) => {
    const nextVariant = {
      ...(abVariants[key] ?? { template_id: "" }),
      ...updates,
    };
    onChange({
      ab_test_enabled: true,
      ab_test_flag: data.ab_test_flag || "email-template-test",
      ab_variants: { ...abVariants, [key]: nextVariant },
    });
  };

  // Fetch step + conversion analytics when flowId and template_id are available.
  useEffect(() => {
    if (!flowId || !data.template_id) return;

    let cancelled = false;
    const requestedFlowId = flowId;
    const requestedTemplateId = data.template_id;
    (async () => {
      try {
        const result = await adminFetch<{
          attributed_orders?: number;
          attributed_revenue?: number;
          step_metrics?: Record<string, StepAnalytics>;
        }>(`email-flows/${requestedFlowId}/analytics`);
        const stepData = result.step_metrics?.[requestedTemplateId];
        if (!cancelled) {
          setAnalyticsResult({
            flowId: requestedFlowId,
            templateId: requestedTemplateId,
            analytics: stepData ?? null,
            // Revenue of THIS email step (last human click), not the whole flow.
            conversion: {
              attributed_orders: Number(stepData?.attributed_orders ?? 0),
              attributed_revenue: Number(stepData?.attributed_revenue ?? 0),
            },
          });
        }
      } catch {
        // No analytics available yet — ignore.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [flowId, data.template_id]);

  // Fetch template details when template changes
  useEffect(() => {
    if (!data.template_id) return;

    let cancelled = false;
    const requestedTemplateId = data.template_id;
    (async () => {
      try {
        const result = await adminFetch<{ email_template?: TemplateDetails }>(
          `email-templates/${requestedTemplateId}`,
        );
        if (!cancelled) {
          setTemplateDetailsResult({
            templateId: requestedTemplateId,
            details: result.email_template ?? null,
          });
        }
      } catch {
        // Ignore — preview is best-effort.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [data.template_id]);

  return (
    <div className="divide-y divide-border">
      {/* Send test first — above the tall preview so it is always visible */}
      <div className="space-y-2 p-4">
        <div>
          <Label className="text-sm font-medium">
            {t("Send a test email")}
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("Subject arrives as")}{" "}
            <span className="font-medium">[TEST] …</span>{" "}
            {t(
              "via this store's Resend account. Check spam if it does not land.",
            )}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            aria-label={t("Test recipient email")}
            className="sm:flex-1"
            disabled={testPending}
            onChange={(event) => {
              setTestEmail(event.target.value);
              if (testStatus) setTestStatus(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void sendTest();
              }
            }}
            placeholder="you@example.com"
            type="email"
            value={testEmail}
          />
          <Button
            disabled={testPending}
            onClick={() => void sendTest()}
            type="button"
          >
            <FlaskConical className="size-4" />
            {testPending ? t("Sending…") : t("Send test")}
          </Button>
        </div>
        {testStatus ? (
          <p
            className={
              testStatus.tone === "ok"
                ? "text-xs text-emerald-700"
                : "text-xs text-destructive"
            }
            role="status"
          >
            {testStatus.text}
          </p>
        ) : null}
      </div>

      {/* Live email preview */}
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <Label className="text-sm font-medium">{t("Email preview")}</Label>
            <p className="truncate text-xs text-muted-foreground">
              {previewSubject ||
                selectedTemplate?.name ||
                t("Select a template to preview")}
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              aria-label={t("Desktop preview")}
              size="sm"
              type="button"
              variant={previewMode === "desktop" ? "default" : "outline"}
              onClick={() => setPreviewMode("desktop")}
            >
              <Monitor className="size-3.5" />
            </Button>
            <Button
              aria-label={t("Mobile preview")}
              size="sm"
              type="button"
              variant={previewMode === "mobile" ? "default" : "outline"}
              onClick={() => setPreviewMode("mobile")}
            >
              <Smartphone className="size-3.5" />
            </Button>
          </div>
        </div>

        {!data.template_id ? (
          <div className="grid h-72 place-items-center rounded-md border border-dashed border-border bg-muted/40 px-4 text-center text-xs text-muted-foreground">
            {t("Choose a template on this step to see the rendered email.")}
          </div>
        ) : templatePreview.isPending ? (
          <div className="grid h-72 place-items-center rounded-md border border-border bg-muted/40 text-xs text-muted-foreground">
            {t("Rendering preview…")}
          </div>
        ) : templatePreview.error || !previewHtml ? (
          <div className="grid h-72 place-items-center rounded-md border border-border bg-muted/40 px-4 text-center text-xs text-muted-foreground">
            {t("Preview unavailable for this template.")}
          </div>
        ) : (
          <div className="overflow-auto rounded-md border border-border bg-[#efefef] p-3">
            <div
              className={`mx-auto ${previewMode === "mobile" ? "max-w-[390px]" : "max-w-full"}`}
            >
              <HtmlPreview
                className="min-h-[28rem] shadow-sm"
                device={previewMode}
                html={previewHtml}
                title={previewSubject || "Email preview"}
              />
            </div>
          </div>
        )}
      </div>

      {/* Email Name & Status */}
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1">
            <Label className="text-sm font-medium">{t("Email name")}</Label>
            <Input
              value={data.name || ""}
              onChange={(e) => onChange({ name: e.target.value })}
              placeholder={selectedTemplate?.name || t("Email step name")}
              className="mt-1"
            />
          </div>
          <div>
            <Label className="text-sm font-medium">{t("Status")}</Label>
            <Select
              value={data.step_status || "live"}
              onValueChange={(value) =>
                onChange({ step_status: value as "live" | "disabled" })
              }
            >
              <SelectTrigger className="mt-1 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="live">
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-green-600" />
                    {t("Live")}
                  </div>
                </SelectItem>
                <SelectItem value="disabled">
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-red-600" />
                    {t("Disabled")}
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Performance Metrics */}
      <div className="space-y-3 p-4">
        <div>
          <Label className="text-sm font-medium">{t("Performance")}</Label>
          <p className="text-xs text-muted-foreground">
            {analytics
              ? t("Based on {count} sent emails", { count: analytics.sent })
              : t("No data yet")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">{t("Sent")}</p>
            <p className="text-sm font-medium">{analytics?.sent ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Open rate")}</p>
            <p className="text-sm font-medium">
              {analytics && analytics.sent > 0
                ? `${analytics.open_rate}%`
                : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {analytics ? `${analytics.opened} opened` : ""}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Click rate")}</p>
            <p className="text-sm font-medium">
              {analytics && analytics.sent > 0
                ? `${analytics.click_rate}%`
                : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {analytics ? `${analytics.clicked} clicked` : ""}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Delivered")}</p>
            <p className="text-sm font-medium">
              {analytics && analytics.sent > 0
                ? `${analytics.delivered}/${analytics.sent}`
                : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Skipped")}</p>
            <p className="text-sm font-medium">{analytics?.skipped ?? 0}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {t("Attributed revenue")}
            </p>
            <p className="text-sm font-medium">
              {conversion
                ? conversion.attributed_revenue.toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                    style: "currency",
                    currency: "NZD",
                  })
                : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {t("Attributed orders")}
            </p>
            <p className="text-sm font-medium">
              {conversion ? conversion.attributed_orders.toLocaleString() : "—"}
            </p>
          </div>
        </div>
      </div>

      {/* Recipient delivery history */}
      <div className="space-y-3 p-4">
        <div>
          <Label className="text-sm font-medium">
            {t("Recipient history")}
          </Label>
          <p className="text-xs text-muted-foreground">
            {deliveryHistory.isPending
              ? t("Loading recipients…")
              : deliveryHistory.data
                ? t("{count} recipients", {
                    count: deliveryHistory.data.total.toLocaleString(),
                  })
                : t("No recipient history yet")}
          </p>
        </div>
        {deliveryHistory.isPending ? (
          <p className="text-xs text-muted-foreground">{t("Loading…")}</p>
        ) : deliveryHistory.error ? (
          <p className="text-xs text-destructive">
            {t("Could not load recipients")}
          </p>
        ) : (deliveryHistory.data?.recipients.length ?? 0) === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("No sends recorded for this step yet.")}
          </p>
        ) : (
          <div className="max-h-72 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Subscriber")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead>{t("Sent")}</TableHead>
                  <TableHead>{t("Opened")}</TableHead>
                  <TableHead>{t("Clicked")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveryHistory.data?.recipients.map((row) => (
                  <TableRow
                    key={`${row.subscriber_email}:${row.delivery_key ?? row.sent_at}`}
                  >
                    <TableCell className="max-w-[12rem] truncate text-xs">
                      {row.subscriber_email}
                    </TableCell>
                    <TableCell className="text-xs capitalize">
                      {row.status}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.sent_at
                        ? new Date(row.sent_at).toLocaleString()
                        : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.opened_at
                        ? new Date(row.opened_at).toLocaleString()
                        : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.clicked_at
                        ? new Date(row.clicked_at).toLocaleString()
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Subject and Sender */}
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-medium">
            {t("Subject and sender")}
          </Label>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowSubjectEdit(!showSubjectEdit)}
          >
            {showSubjectEdit ? t("Done") : t("Edit")}
          </Button>
        </div>

        {!showSubjectEdit ? (
          <div className="space-y-2">
            <div>
              <p className="text-xs text-muted-foreground">
                {t("Subject line")}
              </p>
              <p className="text-sm">
                {data.subject_override ||
                  templateDetails?.subject ||
                  t("Use template default")}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("Preview text")}
              </p>
              <p className="text-sm">
                {data.preview_text_override ||
                  templateDetails?.preview_text ||
                  t("Use template default")}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("Sender")}</p>
              <p className="text-sm">
                {data.sender_name_override || t("Your store")} &lt;
                {data.sender_email_override || "hello@example.com"}&gt;
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <Label className="text-xs">{t("Subject line override")}</Label>
              <Input
                value={data.subject_override || ""}
                onChange={(e) => onChange({ subject_override: e.target.value })}
                placeholder={
                  templateDetails?.subject ||
                  t("Leave empty to use template default")
                }
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{t("Preview text override")}</Label>
              <Input
                value={data.preview_text_override || ""}
                onChange={(e) =>
                  onChange({ preview_text_override: e.target.value })
                }
                placeholder={
                  templateDetails?.preview_text ||
                  t("Leave empty to use template default")
                }
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{t("Sender name override")}</Label>
              <Input
                value={data.sender_name_override || ""}
                onChange={(e) =>
                  onChange({ sender_name_override: e.target.value })
                }
                placeholder={t("Your store")}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{t("Sender email override")}</Label>
              <Input
                value={data.sender_email_override || ""}
                onChange={(e) =>
                  onChange({ sender_email_override: e.target.value })
                }
                placeholder="hello@example.com"
                className="mt-1"
              />
            </div>
          </div>
        )}
      </div>

      {/* Template Selection */}
      <div className="space-y-3 p-4">
        <Label className="text-sm font-medium">{t("Template")}</Label>
        <Select
          value={data.template_id || ""}
          onValueChange={(value) => onChange({ template_id: value })}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder={t("Select template...")} />
          </SelectTrigger>
          <SelectContent>
            {(templates || []).map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* A/B Testing */}
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label className="text-sm font-medium">{t("A/B test")}</Label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(
                "Split recipients deterministically between two email variants",
              )}
            </p>
          </div>
          <Switch
            checked={data.ab_test_enabled ?? false}
            onCheckedChange={setAbTestEnabled}
          />
        </div>

        {data.ab_test_enabled ? (
          <div className="space-y-3">
            <div>
              <Label className="text-xs">{t("Test flag")}</Label>
              <Input
                value={data.ab_test_flag || "email-template-test"}
                onChange={(e) => onChange({ ab_test_flag: e.target.value })}
                placeholder={t("email-template-test")}
                className="mt-1"
              />
            </div>
            {variantEntries.map(([key, variant]) => (
              <div
                key={key}
                className="space-y-2 rounded-lg border border-border bg-muted p-3"
              >
                <div className="text-xs font-medium uppercase text-muted-foreground">
                  {t("Variant")} {key}
                </div>
                <Select
                  value={variant.template_id || ""}
                  onValueChange={(value) =>
                    updateAbVariant(key, { template_id: value })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t("Select template...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(templates || []).map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={variant.subject_override || ""}
                  onChange={(e) =>
                    updateAbVariant(key, { subject_override: e.target.value })
                  }
                  placeholder={t("Optional subject override")}
                />
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Smart Sending */}
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div>
            <Label className="text-sm font-medium">{t("Smart sending")}</Label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("Skip profiles who were emailed recently")}
            </p>
          </div>
          <Switch
            checked={data.skip_recently_emailed ?? false}
            onCheckedChange={(checked) =>
              onChange({ skip_recently_emailed: checked })
            }
          />
        </div>

        {data.skip_recently_emailed ? (
          <div className="flex items-center gap-2">
            <span className="text-sm">{t("Skip if emailed within")}</span>
            <Input
              type="number"
              value={data.skip_recently_emailed_hours ?? 16}
              onChange={(e) =>
                onChange({
                  skip_recently_emailed_hours: parseInt(e.target.value) || 16,
                })
              }
              className="w-16"
              min={1}
            />
            <span className="text-sm">{t("hours")}</span>
          </div>
        ) : null}
      </div>

      {/* Send-time exclusions */}
      <div className="space-y-3 p-4">
        <div>
          <Label className="text-sm font-medium">
            {t("Send-time exclusions")}
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("Recheck customer events immediately before this email sends.")}
          </p>
        </div>
        {[
          {
            description:
              "Do not send recovery or win-back email after a purchase.",
            label: "Placed order since flow started",
            value: "order.placed",
          },
          {
            description: "Let the more specific checkout flow take priority.",
            label: "Checkout abandonment recorded since flow started",
            value: "checkout.abandoned",
          },
          {
            description:
              "Do not send a post-delivery follow-up for a returned order.",
            label: "Order returned since flow started",
            value: "order.returned",
          },
        ].map((option) => (
          <div
            className="flex items-start justify-between gap-4"
            key={option.value}
          >
            <div>
              <p className="text-sm">{t(option.label)}</p>
              <p className="text-xs text-muted-foreground">
                {t(option.description)}
              </p>
            </div>
            <Switch
              checked={excludedEventTypes.includes(option.value)}
              onCheckedChange={(checked) =>
                toggleExcludedEvent(option.value, checked)
              }
            />
          </div>
        ))}
        {excludedEventTypes.length > 0 ? (
          <div className="flex items-start justify-between gap-4 border-t pt-3">
            <div>
              <p className="text-sm">{t("Only match the triggering order")}</p>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Use the order ID so activity on another order does not suppress this email.",
                )}
              </p>
            </div>
            <Switch
              checked={
                data.skip_if_event_types_since_start_order_scoped ?? false
              }
              onCheckedChange={(checked) =>
                onChange({
                  skip_if_event_types_since_start_order_scoped: checked,
                })
              }
            />
          </div>
        ) : null}
      </div>

      {/* UTM Tracking */}
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div>
            <Label className="text-sm font-medium">{t("UTM tracking")}</Label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("Add UTM parameters to all links")}
            </p>
          </div>
          <Switch
            checked={data.enable_utm ?? false}
            onCheckedChange={(checked) => onChange({ enable_utm: checked })}
          />
        </div>

        {data.enable_utm ? (
          <div className="space-y-2">
            <div>
              <Label className="text-xs">utm_source</Label>
              <Input
                value={data.utm_source || "email"}
                onChange={(e) => onChange({ utm_source: e.target.value })}
                placeholder="email"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">utm_medium</Label>
              <Input
                value={data.utm_medium || "flow"}
                onChange={(e) => onChange({ utm_medium: e.target.value })}
                placeholder="flow"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">utm_campaign</Label>
              <Input
                value={data.utm_campaign || ""}
                onChange={(e) => onChange({ utm_campaign: e.target.value })}
                placeholder="{{flow_name}}"
                className="mt-1"
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default EmailDetailPanel;
