"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { Ban, Plus, Trash2 } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import { Input } from "../../../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../../components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import type { MessageSuppression } from "../../admin-types";
import { useMessagingCompatibility } from "../../contract";
import {
  useAdminCreate,
  useAdminDelete,
  useMessageSuppressions,
} from "../../use-admin";
import { useDocumentLocale } from "../../use-document-locale";

const suppressionSchema = z.object({
  email: z.string().email(),
  reason: z.enum(["bounce", "complaint", "manual", "unsubscribe"]),
});

type SuppressionForm = z.infer<typeof suppressionSchema>;

const copy = {
  zh: {
    title: "抑制名单",
    description: "查看硬退信、投诉、手动屏蔽与退订抑制。",
    manualAdd: "手动添加",
    email: "邮箱",
    reason: "原因",
    manual: "手动",
    bounce: "退信",
    complaint: "投诉",
    unsubscribe: "退订",
    add: "添加",
    activeSuppressions: "有效抑制",
    loading: "加载抑制名单",
    source: "来源",
    created: "创建时间",
    action: "操作",
    clear: "清除",
    unknown: "未知",
    noActive: "暂无有效抑制。",
    suppressionAdded: "抑制已添加",
    addFailed: "添加抑制失败",
    clearConfirm: (reason: string, email: string) =>
      `清除 ${email} 的 ${reason} 抑制？符合条件的邮件之后可能恢复发送。`,
    suppressionCleared: "抑制已清除",
    clearFailed: "清除失败",
  },
  en: {
    title: "Suppressions",
    description:
      "Review hard bounces, complaints, manual blocks, and unsubscribe suppressions.",
    manualAdd: "Manual Add",
    email: "Email",
    reason: "Reason",
    manual: "Manual",
    bounce: "Bounce",
    complaint: "Complaint",
    unsubscribe: "Unsubscribe",
    add: "Add",
    activeSuppressions: "Active Suppressions",
    loading: "Loading suppressions",
    source: "Source",
    created: "Created",
    action: "Action",
    clear: "Clear",
    unknown: "unknown",
    noActive: "No active suppressions.",
    suppressionAdded: "Suppression added",
    addFailed: "Suppression add failed",
    clearConfirm: (reason: string, email: string) =>
      `Clear the ${reason} suppression for ${email}? Future eligible email may resume.`,
    suppressionCleared: "Suppression cleared",
    clearFailed: "Clear failed",
  },
} as const;

export default function SuppressionsPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const compatibility = useMessagingCompatibility();
  const suppressions = useMessageSuppressions();
  const addSuppression = useAdminCreate<SuppressionForm & { source: string }>(
    "message-suppressions",
    ["message-suppressions", "dashboard"],
  );
  const removeSuppression = useAdminDelete("message-suppressions", [
    "message-suppressions",
    "dashboard",
  ]);
  const form = useForm<SuppressionForm>({
    defaultValues: { email: "", reason: "manual" },
    resolver: zodResolver(suppressionSchema),
  });
  const selectedReason = useWatch({
    control: form.control,
    name: "reason",
  });

  const reasonLabels = {
    bounce: t.bounce,
    complaint: t.complaint,
    manual: t.manual,
    unsubscribe: t.unsubscribe,
  } as const;

  async function onSubmit(values: SuppressionForm) {
    if (!compatibility.canEdit) return;
    try {
      await addSuppression.mutateAsync({ ...values, source: "admin" });
      form.reset({ email: "", reason: "manual" });
      toast.success(t.suppressionAdded);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.addFailed);
    }
  }

  async function clear(suppression: MessageSuppression) {
    if (!compatibility.canEdit) return;
    if (
      !window.confirm(t.clearConfirm(suppression.reason, suppression.email))
    ) {
      return;
    }
    try {
      await removeSuppression.mutateAsync(suppression.id);
      toast.success(t.suppressionCleared);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.clearFailed);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader title={t.title} description={t.description} />

      {suppressions.error ? (
        <ErrorState
          error={suppressions.error}
          onRetry={() => void suppressions.refetch()}
        />
      ) : null}

      <section className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Ban className="size-4" />
              {t.manualAdd}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-4" onSubmit={form.handleSubmit(onSubmit)}>
              <label className="grid gap-2 text-sm font-medium">
                {t.email}
                <Input type="email" {...form.register("email")} />
              </label>
              <label className="grid gap-2 text-sm font-medium">
                {t.reason}
                <Select
                  value={selectedReason}
                  onValueChange={(value) =>
                    form.setValue("reason", value as SuppressionForm["reason"])
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">
                      {reasonLabels.manual}
                    </SelectItem>
                    <SelectItem value="bounce">
                      {reasonLabels.bounce}
                    </SelectItem>
                    <SelectItem value="complaint">
                      {reasonLabels.complaint}
                    </SelectItem>
                    <SelectItem value="unsubscribe">
                      {reasonLabels.unsubscribe}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <Button
                disabled={!compatibility.canEdit || addSuppression.isPending}
                type="submit"
              >
                <Plus className="size-4" />
                {t.add}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>{t.activeSuppressions}</CardTitle>
          </CardHeader>
          <CardContent>
            {suppressions.isPending ? (
              <LoadingState label={t.loading} />
            ) : suppressions.error ? null : (suppressions.data ?? []).length >
              0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.email}</TableHead>
                    <TableHead>{t.reason}</TableHead>
                    <TableHead>{t.source}</TableHead>
                    <TableHead>{t.created}</TableHead>
                    <TableHead className="text-right">{t.action}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(suppressions.data ?? []).map((suppression) => (
                    <TableRow key={suppression.id}>
                      <TableCell className="font-medium">
                        {suppression.email}
                      </TableCell>
                      <TableCell>
                        <StatusBadge value={suppression.reason} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {suppression.source}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {suppression.created_at
                          ? format(
                              new Date(suppression.created_at),
                              "MMM d, yyyy HH:mm",
                            )
                          : t.unknown}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          disabled={
                            !compatibility.canEdit ||
                            removeSuppression.isPending
                          }
                          size="sm"
                          variant="outline"
                          onClick={() => clear(suppression)}
                        >
                          <Trash2 className="size-4" />
                          {t.clear}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState message={t.noActive} />
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
