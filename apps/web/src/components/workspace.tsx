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
import { PreferenceControls, usePreferences } from "@/lib/preferences";
import { StandaloneErmesProvider } from "./image-picker";

function StoreSwitcher() {
  const { t } = usePreferences();
  const { ready, stores, storeId, setStoreId, store } = useStoreScope();
  if (!ready) {
    return <p className="store-switcher-hint">{t("loadingStores")}</p>;
  }
  if (!stores.length) {
    return (
      <p className="store-switcher-hint">
        {t("noStores")} <Link href="/onboarding">{t("connectionsSetup")}</Link>{" "}
        {t("addStore")}
      </p>
    );
  }
  return (
    <label className="store-switcher">
      <span>{t("currentStore")}</span>
      <select
        aria-label={t("switchStore")}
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
        <small>{t("noShopifyDomain")}</small>
      )}
    </label>
  );
}

function NavLinks() {
  const { t } = usePreferences();
  const path = usePathname();
  const links = [
    ["", t("navOverview")],
    ["templates", t("navTemplates")],
    ["campaigns", t("navCampaigns")],
    ["flows", t("navFlows")],
    ["forms", t("navForms")],
    ["profiles", t("navSubscribers")],
    ["lists", t("navLists")],
    ["segments", t("navSegments")],
    ["events", t("navEvents")],
    ["suppressions", t("navSuppressions")],
    ["runtime", t("navRuntime")],
  ] as const;
  return (
    <nav aria-label="primary">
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
  );
}

export function Workspace({
  children,
  email,
}: {
  children: ReactNode;
  email: string;
}) {
  const { t } = usePreferences();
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
                <p className="eyebrow">{t("workspaceEyebrow")}</p>
                <StoreSwitcher />
                <PreferenceControls compact />
                <NavLinks />
                <div className="nav-bottom">
                  <Link href="/onboarding">{t("installSettings")}</Link>
                  <a href="https://github.com/giaggiola/Ermes">
                    {t("sourceCode")}
                  </a>
                  <small>{email}</small>
                  <button
                    onClick={async () => {
                      await fetch("/api/auth/logout", { method: "POST" });
                      router.push("/login");
                      router.refresh();
                    }}
                  >
                    {t("signOut")}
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
                  <span>{t("privateWorkspace")}</span>
                  <Link href="/onboarding">{t("installSettings")}</Link>
                </div>
                {children}
              </main>
            </div>
            <Toaster richColors closeButton position="top-center" />
          </StoreScopeProvider>
        </MessagingContractProvider>
      </StandaloneErmesProvider>
    </QueryClientProvider>
  );
}
