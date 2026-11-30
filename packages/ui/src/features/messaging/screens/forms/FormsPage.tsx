"use client";

import { useErmesHost } from "../../../../host";
import { createDefaultSignupForm } from "../../contracts/signup-form-schema";
import { MoreHorizontal, Plus, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";

import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent } from "../../../../components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../../components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import type { SignupForm } from "../../admin-types";
import {
  useAdminCreate,
  useAdminDelete,
  useSignupForms,
} from "../../use-admin";
import { useMessagingCompatibility } from "../../contract";
import { useDocumentLocale } from "../../use-document-locale";

const copy = {
  zh: {
    title: "注册表单",
    description: "构建在店面收集邮件订阅者的弹窗与侧栏。",
    createForm: "创建表单",
    manageHint: "管理表单内容、定向与发布。",
    loading: "加载注册表单",
    name: "名称",
    status: "状态",
    edit: "编辑",
    editForm: "编辑表单",
    actionsFor: (name: string) => `${name} 的操作`,
    abTests: "A/B 测试与结果",
    deleteForm: "删除表单",
    noForms: "暂无注册表单。创建一个以替换店面弹窗。",
    createFailed: "创建表单失败",
    deleteConfirm: (name: string) => `删除「${name}」？此操作无法撤销。`,
    formDeleted: "表单已删除",
    deleteFailed: "删除表单失败",
  },
  en: {
    title: "Sign-up forms",
    description:
      "Build the pop-ups and flyouts that collect newsletter subscribers on the storefront.",
    createForm: "Create form",
    manageHint: "Manage form content, targeting, and publishing.",
    loading: "Loading sign-up forms",
    name: "Name",
    status: "Status",
    edit: "Edit",
    editForm: "Edit form",
    actionsFor: (name: string) => `Actions for ${name}`,
    abTests: "A/B tests and results",
    deleteForm: "Delete form",
    noForms:
      "No sign-up forms yet. Create one to replace the storefront pop-up.",
    createFailed: "Failed to create form",
    deleteConfirm: (name: string) =>
      `Delete "${name}"? This cannot be undone.`,
    formDeleted: "Form deleted",
    deleteFailed: "Failed to delete form",
  },
} as const;

export default function FormsPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const router = useRouter();
  const experimentsEnabled = Boolean(useErmesHost().formExperiments);
  const compatibility = useMessagingCompatibility();
  const forms = useSignupForms();
  const createForm = useAdminCreate<Record<string, unknown>>("signup-forms", [
    "signup-forms",
  ]);
  const deleteForm = useAdminDelete("signup-forms", ["signup-forms"]);

  const rows = forms.data ?? [];

  async function create() {
    if (!compatibility.canEdit) return;
    try {
      const created = (await createForm.mutateAsync({
        name: "Untitled form",
        type: "popup",
        status: "draft",
        document: createDefaultSignupForm(),
      })) as { signup_form?: SignupForm };
      const id = created.signup_form?.id;
      if (id) router.push(`/messaging/forms/${id}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.createFailed,
      );
    }
  }

  async function remove(form: SignupForm) {
    if (!compatibility.canEdit) return;
    if (!window.confirm(t.deleteConfirm(form.name))) return;
    try {
      await deleteForm.mutateAsync(form.id);
      toast.success(t.formDeleted);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t.deleteFailed,
      );
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t.title}
        description={t.description}
        actions={
          <Button
            onClick={create}
            disabled={!compatibility.canEdit || createForm.isPending}
          >
            <Plus className="size-4" />
            {t.createForm}
          </Button>
        }
      />

      {forms.error ? (
        <ErrorState error={forms.error} onRetry={() => void forms.refetch()} />
      ) : null}
      <Card className="gap-0 rounded-lg py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6">
          <span className="text-sm text-muted-foreground">{t.manageHint}</span>
        </div>
        <CardContent className="px-0 py-2">
          {forms.isPending ? (
            <LoadingState label={t.loading} />
          ) : forms.error ? null : rows.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.name}</TableHead>
                  <TableHead>{t.status}</TableHead>
                  <TableHead className="text-right">{t.edit}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((form) => {
                  return (
                    <TableRow
                      key={form.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/messaging/forms/${form.id}`)}
                    >
                      <TableCell>
                        <div className="grid gap-1">
                          <span className="font-medium">{form.name}</span>
                          <span className="text-xs capitalize text-muted-foreground">
                            {form.type}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          value={
                            form.status === "published" ? "active" : "draft"
                          }
                        />
                      </TableCell>
                      <TableCell
                        className="text-right"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/messaging/forms/${form.id}`}>
                            <Pencil className="size-4" />
                            {t.editForm}
                          </Link>
                        </Button>
                      </TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              aria-label={t.actionsFor(form.name)}
                              size="icon-sm"
                              variant="ghost"
                            >
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onSelect={() =>
                                router.push(`/messaging/forms/${form.id}`)
                              }
                            >
                              {t.editForm}
                            </DropdownMenuItem>
                            {experimentsEnabled && (
                              <DropdownMenuItem
                                onSelect={() =>
                                  router.push(
                                    `/messaging/forms/${form.id}/experiment`,
                                  )
                                }
                              >
                                {t.abTests}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              disabled={!compatibility.canEdit}
                              onSelect={() => void remove(form)}
                              variant="destructive"
                            >
                              {t.deleteForm}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <EmptyState message={t.noForms} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
