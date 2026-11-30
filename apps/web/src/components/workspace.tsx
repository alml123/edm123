"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import {
  MessagingContractProvider,
  StoreScopeProvider,
  useStoreScope,
} from "@ermes/ui";
import { StandaloneErmesProvider } from "./image-picker";

const links = [
  ["", "总览"],
  ["templates", "模板"],
  ["campaigns", "活动"],
  ["flows", "自动化"],
  ["forms", "报名表单"],
  ["profiles", "订阅者"],
  ["segments", "分群"],
  ["events", "活动记录"],
  ["suppressions", "抑制名单"],
  ["runtime", "发信设置"],
] as const;

function StoreSwitcher() {
  const { ready, stores, storeId, setStoreId, store } = useStoreScope();
  if (!ready) {
    return <p className="store-switcher-hint">正在加载店铺…</p>;
  }
  if (!stores.length) {
    return (
      <p className="store-switcher-hint">
        尚未连接店铺。请先到{" "}
        <Link href="/onboarding">连接与设置</Link> 添加。
      </p>
    );
  }
  return (
    <label className="store-switcher">
      <span>当前店铺</span>
      <select
        aria-label="切换运营店铺"
        value={storeId ?? ""}
        onChange={(event) => setStoreId(event.target.value)}
      >
        {stores.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
            {row.shopDomain ? ` · ${row.shopDomain}` : ""}
          </option>
        ))}
      </select>
      {store?.shopDomain ? (
        <small>{store.shopDomain}</small>
      ) : (
        <small>未绑定 Shopify 域名</small>
      )}
    </label>
  );
}

export function Workspace({
  children,
  email,
}: {
  children: ReactNode;
  email: string;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  const path = usePathname(),
    router = useRouter();
  const editor = /\/messaging\/(flows|templates|forms)\/[^/]+$/.test(path);
  return (
    <QueryClientProvider client={client}>
      <StandaloneErmesProvider>
        <MessagingContractProvider>
          <StoreScopeProvider>
            <div className="workspace">
              <aside className="workspace-nav">
                <Link className="wordmark" href="/messaging">
                  ermes<span>↗</span>
                </Link>
                <p className="eyebrow">邮件运营工作台</p>
                <StoreSwitcher />
                <nav aria-label="主导航">
                  {links.map(([route, label]) => (
                    <Link
                      key={route}
                      href={`/messaging${route ? "/" + route : ""}`}
                      aria-current={
                        path === `/messaging${route ? "/" + route : ""}`
                          ? "page"
                          : undefined
                      }
                    >
                      {label}
                    </Link>
                  ))}
                </nav>
                <div className="nav-bottom">
                  <Link href="/onboarding">连接与设置 ↗</Link>
                  <a href="https://github.com/giaggiola/Ermes">
                    源码 · AGPLv3
                  </a>
                  <small>{email}</small>
                  <button
                    onClick={async () => {
                      await fetch("/api/auth/logout", { method: "POST" });
                      router.push("/login");
                      router.refresh();
                    }}
                  >
                    退出登录
                  </button>
                </div>
              </aside>
              <main
                className={
                  editor
                    ? "workspace-content editor-content"
                    : "workspace-content"
                }
              >
                <div className="workspace-top">
                  <span>ERMES / 私有工作台</span>
                  <Link href="/onboarding">安装设置 ↗</Link>
                </div>
                {children}
              </main>
            </div>
            <Toaster richColors />
          </StoreScopeProvider>
        </MessagingContractProvider>
      </StandaloneErmesProvider>
    </QueryClientProvider>
  );
}
