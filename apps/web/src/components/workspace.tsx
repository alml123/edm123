"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import {
  MessagingContractProvider,
  OpsBanner,
  StoreScopeProvider,
  useStoreScope,
} from "@ermes/ui";
import {
  PreferenceControls,
  QuickPreferenceToggles,
  usePreferences,
} from "@/lib/preferences";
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
  const groups = [
    [
      t("navGroupInsights"),
      [
        ["stores", t("navAllStores")],
        ["", t("navOverview")],
        ["attribution", t("navAttribution")],
      ],
    ],
    [
      t("navGroupMarketing"),
      [
        ["campaigns", t("navCampaigns")],
        ["flows", t("navFlows")],
        ["templates", t("navTemplates")],
        ["brand", t("navBrandKit")],
        ["forms", t("navForms")],
      ],
    ],
    [
      t("navGroupAudience"),
      [
        ["profiles", t("navSubscribers")],
        ["lists", t("navLists")],
        ["segments", t("navSegments")],
        ["suppressions", t("navSuppressions")],
      ],
    ],
    [
      t("navGroupSystem"),
      [
        ["health", t("navHealth")],
        ["events", t("navEvents")],
        ["runtime", t("navRuntime")],
      ],
    ],
  ] as const;
  return (
    <nav aria-label="primary">
      {groups.map(([group, links]) => (
        <div className="nav-group" key={group}>
          <span className="nav-group-label">{group}</span>
          {links.map(([route, label]) => {
            const href = `/messaging${route ? "/" + route : ""}`;
            const current = route
              ? path === href || path.startsWith(`${href}/`)
              : path === href;
            return (
              <Link
                key={route}
                href={href}
                aria-current={current ? "page" : undefined}
              >
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Always-visible reminder of which store every action applies to. */
function OperatingStoreBadge() {
  const { t } = usePreferences();
  const { store } = useStoreScope();
  if (!store) return <span />;
  return (
    <span className="operating-store">
      <span className="operating-store-dot" aria-hidden />
      {t("operatingStore")} · <strong>{store.name}</strong>
    </span>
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
                  <OperatingStoreBadge />
                  <div className="workspace-top-actions">
                    <QuickPreferenceToggles />
                    <Link href="/onboarding">{t("installSettings")}</Link>
                  </div>
                </div>
                <OpsBanner />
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
