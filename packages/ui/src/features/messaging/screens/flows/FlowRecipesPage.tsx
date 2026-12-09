"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Download } from "lucide-react";
import { toast } from "sonner";

import { adminFetch, jsonBody } from "../../admin-api";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import { useOptionalStoreScope } from "../../store-scope";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { useDocumentLocale } from "../../use-document-locale";

export interface StoreFlowRecipe {
  description: string;
  flow_id: string | null;
  flow_installed: boolean;
  flow_status: string | null;
  key: string;
  message_kind: string;
  name: string;
  step_count: number;
  tags: string[];
  template_count: number;
  trigger_event: string;
}

const GROUPS: { id: string; keys: string[] }[] = [
  {
    id: "growth",
    keys: ["welcome", "referral-invitation", "referral-reward"],
  },
  {
    id: "recovery",
    keys: [
      "abandoned-cart",
      "abandoned-checkout",
      "back-in-stock",
      "price-drop",
      "cart-item-price-drop",
      "win-back-30-days",
    ],
  },
  {
    id: "orders",
    keys: [
      "order-confirmation",
      "order-shipped",
      "order-out-for-delivery",
      "order-delivered",
      "order-delivery-failed",
      "order-returned",
      "gift-card-issued",
      "post-delivery-follow-up",
    ],
  },
];

const copy = {
  zh: {
    title: "流程配方库",
    description:
      "标准自动化流程，一键装进当前店铺。只新建、不覆盖：已有流程和模板一律不动；装好的流程是草稿，邮件步骤默认停用，检查后再启用。",
    back: "返回流程",
    noStore: "请先在顶部选择店铺。",
    loading: "正在加载配方",
    installTo: (store: string) => `安装到 ${store}`,
    installAll: (n: number, store: string) => `全部安装到 ${store}（${n}）`,
    installed: "已安装",
    open: "打开",
    installing: "安装中…",
    done: (n: number) => (n ? `已新建 ${n} 个草稿流程` : "这些配方已安装"),
    failed: "安装失败",
    confirmAll: (n: number, store: string) =>
      `将在「${store}」新建 ${n} 个草稿流程（邮件步骤停用）。不会改动任何现有流程或模板。继续？`,
    trigger: "触发",
    marketing: "营销",
    transactional: "交易",
    steps: (n: number) => `${n} 步`,
    groups: {
      growth: "增长与欢迎",
      recovery: "挽回与转化",
      orders: "订单旅程",
    } as Record<string, string>,
    scope: (name: string) => `当前店铺：${name}。其它店铺不受影响。`,
  },
  en: {
    title: "Flow recipes",
    description:
      "Standard automations, installed into the current store in one click. Create-only: existing flows and templates are never touched; new flows land as drafts with email steps disabled so you can review first.",
    back: "Back to flows",
    noStore: "Choose a store at the top first.",
    loading: "Loading recipes",
    installTo: (store: string) => `Install to ${store}`,
    installAll: (n: number, store: string) => `Install all to ${store} (${n})`,
    installed: "Installed",
    open: "Open",
    installing: "Installing…",
    done: (n: number) =>
      n ? `Created ${n} draft flow${n === 1 ? "" : "s"}` : "Already installed",
    failed: "Install failed",
    confirmAll: (n: number, store: string) =>
      `Create ${n} draft flows in "${store}" (email steps disabled). No existing flow or template is changed. Continue?`,
    trigger: "Trigger",
    marketing: "Marketing",
    transactional: "Transactional",
    steps: (n: number) => `${n} step${n === 1 ? "" : "s"}`,
    groups: {
      growth: "Growth & welcome",
      recovery: "Recovery & conversion",
      orders: "Order journey",
    } as Record<string, string>,
    scope: (name: string) => `Store: ${name}. Other stores are not affected.`,
  },
} as const;

export function useStoreFlowRecipes(storeId: string | null) {
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ recipes: StoreFlowRecipe[] }>(
        `v2/flow-recipes?store_id=${encodeURIComponent(storeId ?? "")}`,
      ).then((data) => data.recipes),
    queryKey: ["messaging", "flow-recipes", storeId],
  });
}

export default function FlowRecipesPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const scope = useOptionalStoreScope();
  const storeId = scope?.storeId ?? null;
  const storeName = scope?.store?.name ?? "";
  const recipes = useStoreFlowRecipes(storeId);
  const queryClient = useQueryClient();
  const [pendingKeys, setPendingKeys] = useState<string[]>([]);

  const install = useMutation({
    mutationFn: (keys: string[]) =>
      adminFetch<{
        installation: { created_flow_ids: string[] };
      }>(
        "v2/flow-recipes/install",
        jsonBody({ recipe_keys: keys, store_id: storeId }),
      ),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t.failed),
    onSettled: () => setPendingKeys([]),
    onSuccess: async (result) => {
      toast.success(t.done(result.installation.created_flow_ids.length));
      await Promise.all(
        ["flow-recipes", "email-flows", "email-templates"].map((key) =>
          queryClient.invalidateQueries({ queryKey: ["messaging", key] }),
        ),
      );
    },
  });

  const run = (keys: string[]) => {
    if (!storeId || install.isPending || !keys.length) return;
    setPendingKeys(keys);
    install.mutate(keys);
  };

  const missing = (recipes.data ?? []).filter((row) => !row.flow_installed);

  const header = (
    <PageHeader
      actions={
        <>
          <Button asChild size="sm" variant="ghost">
            <Link href="/messaging/flows">
              <ArrowLeft className="size-4" />
              {t.back}
            </Link>
          </Button>
          {missing.length ? (
            <Button
              disabled={install.isPending}
              onClick={() => {
                if (window.confirm(t.confirmAll(missing.length, storeName)))
                  run(missing.map((row) => row.key));
              }}
              size="sm"
            >
              <Download className="size-4" />
              {t.installAll(missing.length, storeName)}
            </Button>
          ) : null}
        </>
      }
      description={t.description}
      title={t.title}
    />
  );

  if (!storeId) {
    return (
      <div className="grid gap-6">
        {header}
        <EmptyState message={t.noStore} />
      </div>
    );
  }
  if (recipes.isError) {
    return (
      <div className="grid gap-6">
        {header}
        <ErrorState
          error={recipes.error}
          onRetry={() => void recipes.refetch()}
        />
      </div>
    );
  }
  if (!recipes.data) {
    return (
      <div className="grid gap-6">
        {header}
        <LoadingState label={t.loading} />
      </div>
    );
  }

  const byKey = new Map(recipes.data.map((row) => [row.key, row]));
  const grouped = new Set(GROUPS.flatMap((group) => group.keys));
  const groups = [
    ...GROUPS.map((group) => ({
      id: group.id,
      rows: group.keys
        .map((key) => byKey.get(key))
        .filter((row): row is StoreFlowRecipe => Boolean(row)),
    })),
    {
      id: "other",
      rows: recipes.data.filter((row) => !grouped.has(row.key)),
    },
  ].filter((group) => group.rows.length);

  return (
    <div className="grid gap-6">
      {header}
      <p className="-mt-3 text-xs text-muted-foreground">
        {t.scope(storeName)}
      </p>
      {groups.map((group) => (
        <section className="grid gap-3" key={group.id}>
          <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {t.groups[group.id] ?? group.id}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {group.rows.map((row) => {
              const busy = install.isPending && pendingKeys.includes(row.key);
              return (
                <Card className="rounded-lg" key={row.key}>
                  <CardHeader className="gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{row.name}</CardTitle>
                      <Badge className="shrink-0" variant="outline">
                        {row.message_kind === "transactional"
                          ? t.transactional
                          : t.marketing}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {row.description}
                    </p>
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span>
                        {t.trigger}:{" "}
                        <code className="font-mono">{row.trigger_event}</code>
                      </span>
                      <span>· {t.steps(row.step_count)}</span>
                    </div>
                    {row.flow_installed && row.flow_id ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-sm">
                          <Check className="size-4 text-emerald-600" />
                          {t.installed}
                          {row.flow_status ? (
                            <StatusBadge value={row.flow_status} />
                          ) : null}
                        </span>
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/messaging/flows/${encodeURIComponent(row.flow_id)}`}
                          >
                            {t.open}
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <Button
                        disabled={install.isPending}
                        onClick={() => run([row.key])}
                        size="sm"
                        variant="outline"
                      >
                        <Download className="size-4" />
                        {busy ? t.installing : t.installTo(storeName)}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
