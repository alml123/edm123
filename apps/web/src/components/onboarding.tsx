"use client";
import Link from "next/link";
import { useState, useEffect, type FormEvent } from "react";
import {
  ShopifySetupGuide,
  ShopifyStorefrontSetup,
  type ShopifySetupInfo,
} from "./shopify-setup-guide";
import type {
  InstallationStatus,
  MerchantSettings,
} from "@ermes/core/installation";
import type { StoreStatus } from "@ermes/core/stores";
import { PreferenceControls, usePreferences } from "@/lib/preferences";

type SetupStatus = InstallationStatus & {
  id?: string;
  name?: string;
};

function toSetupStatus(store: StoreStatus): SetupStatus {
  return {
    id: store.id,
    name: store.name,
    merchant: store.merchant,
    credentials: store.credentials,
    shopDomain: store.shopDomain,
    deliveryEnabled: store.deliveryEnabled,
    shopifyVerifiedAt: store.shopifyVerifiedAt,
    shopifyConnectorActive: store.shopifyConnectorActive,
    shopifySync: store.shopifySync,
  };
}

export function Onboarding({
  initial,
  shopifySetup,
  initialStep = 0,
}: {
  initial: InstallationStatus;
  shopifySetup: ShopifySetupInfo;
  initialStep?: number;
}) {
  const { t } = usePreferences();
  const steps = [
    t("stepShopify"),
    t("stepStore"),
    t("stepEmail"),
    t("stepImages"),
    t("stepReady"),
  ];
  const [stores, setStores] = useState<StoreStatus[]>([]),
    [selectedStoreId, setSelectedStoreId] = useState<string>(""),
    [status, setStatus] = useState<SetupStatus>(initial),
    [step, setStep] = useState(initialStep),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [reviewingShopify, setReviewingShopify] = useState(false),
    [clientId, setClientId] = useState(""),
    [merchant, setMerchant] = useState<MerchantSettings>(
      initial.merchant ?? {
        storeName: "",
        storefrontUrl: "",
        senderName: "",
        senderEmail: "",
        logoUrl: "",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    );
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);
  useEffect(() => {
    void fetch("/api/stores")
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        const rows = (payload?.stores ?? []) as StoreStatus[];
        if (!rows.length) return;
        setStores(rows);
        const preferred =
          rows.find((row) => !row.shopifyVerifiedAt)?.id ??
          rows.find((row) => !row.credentials.resendApiKey)?.id ??
          rows.find((row) => !row.deliveryEnabled)?.id ??
          rows[0].id;
        setSelectedStoreId((current) => current || preferred);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!selectedStoreId) return;
    let cancelled = false;
    void fetch(`/api/stores/${encodeURIComponent(selectedStoreId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((store: StoreStatus | null) => {
        if (cancelled || !store) return;
        const next = toSetupStatus(store);
        setStatus(next);
        setMerchant(
          store.merchant ?? {
            storeName: store.name || "",
            storefrontUrl: "",
            senderName: store.name || "",
            senderEmail: "",
            logoUrl: "",
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        );
        setClientId("");
        setReviewingShopify(false);
        setError("");
        setNotice("");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedStoreId]);
  useEffect(() => {
    if (step !== 0 || !status.shopifyConnectorActive || !selectedStoreId)
      return;
    const timer = setInterval(() => {
      void fetch(`/api/stores/${encodeURIComponent(selectedStoreId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((store: StoreStatus | null) => {
          if (store) setStatus(toSetupStatus(store));
        })
        .catch(() => undefined);
    }, 10000);
    return () => clearInterval(timer);
  }, [step, status.shopifyConnectorActive, selectedStoreId]);
  const field = (name: keyof MerchantSettings) => ({
    value: merchant[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setMerchant((current) => ({ ...current, [name]: event.target.value })),
  });
  async function refreshSelectedStore() {
    if (!selectedStoreId) throw new Error(t("couldNotRefresh"));
    const refreshed = await fetch(
      `/api/stores/${encodeURIComponent(selectedStoreId)}`,
    );
    if (!refreshed.ok) throw new Error(t("couldNotRefresh"));
    const store = (await refreshed.json()) as StoreStatus;
    setStatus(toSetupStatus(store));
    setStores((current) =>
      current.map((row) => (row.id === store.id ? store : row)),
    );
    return store;
  }
  async function action(name: string, value?: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!selectedStoreId) throw new Error(t("selectStoreFirst"));
      let endpoint = `/api/stores/${encodeURIComponent(selectedStoreId)}`;
      let body: { action: string; value?: unknown } = { action: name, value };
      if (name === "merchant-and-sync") {
        const merchantResponse = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "merchant", value }),
        });
        const merchantResult = await merchantResponse.json();
        if (!merchantResponse.ok) throw new Error(merchantResult.message);
        body = { action: "shopify-sync", value: { enabled: true } };
      }
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      await refreshSelectedStore();
      if (name === "connect-shopify") {
        setMerchant((current) => ({
          ...current,
          ...result.profile,
          senderName: current.senderName || result.profile.senderName,
          senderEmail: current.senderEmail || result.profile.senderEmail,
        }));
        setReviewingShopify(true);
        setClientId("");
        setStep(1);
        setNotice(t("storeConnected"));
      } else
        setNotice(
          name === "merchant-and-sync"
            ? t("storeSavedSync")
            : t("settingsSaved"),
        );
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : t("couldNotSave"));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function submit(
    event: FormEvent<HTMLFormElement>,
    name: string,
    next?: number,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = Object.fromEntries(
      [...new FormData(form)].filter(
        ([, v]) =>
          name === "merchant" || name === "merchant-and-sync" || v !== "",
      ),
    );
    if (await action(name, value)) {
      if (name === "integrations") form.reset();
      if (name === "merchant" || name === "merchant-and-sync")
        setReviewingShopify(false);
      if (next !== undefined) setStep(next);
    }
  }
  return (
    <div className="setup-shell">
      <aside className="setup-aside">
        <Link className="wordmark" href="/messaging">
          ermes<span>↗</span>
        </Link>
        <PreferenceControls />
        <div>
          <p className="eyebrow">{t("setupLetsGo")}</p>
          <h1>{t("setupHomeTitle")}</h1>
          <p>{t("setupHomeSub")}</p>
        </div>
        <nav aria-label={t("setupStepsAria")}>
          {steps.map((name, index) => (
            <button
              key={`${index}-${name}`}
              disabled={busy}
              aria-current={step === index ? "step" : undefined}
              onClick={() => {
                setStep(index);
                setError("");
                setNotice("");
              }}
            >
              <span>{index + 1}</span>
              {name}
            </button>
          ))}
        </nav>
        <small>{t("setupReturnHint")}</small>
      </aside>
      <main className="setup-main">
        <div className="setup-top">
          <span>SETUP / {String(step + 1).padStart(2, "0")}</span>
          <Link href="/messaging">{t("setupExplore")}</Link>
        </div>
        {stores.length > 0 && (
          <label className="setup-store-picker">
            {t("configureStore")}
            <select
              value={selectedStoreId}
              onChange={(event) => {
                setSelectedStoreId(event.target.value);
              }}
            >
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                  {store.shopDomain ? ` · ${store.shopDomain}` : ""}
                  {" · "}
                  {!store.shopifyVerifiedAt
                    ? t("storeNeedsShopify")
                    : !store.credentials.resendApiKey
                      ? t("storeNeedsResend")
                      : store.deliveryEnabled
                        ? t("storeDeliveryOn")
                        : t("storeShopifyReady")}
                </option>
              ))}
            </select>
          </label>
        )}
        {step === 1 && (
          <section>
            <p className="eyebrow">{t("makeItYours")}</p>
            <h2>{reviewingShopify ? t("reviewStore") : t("tellStore")}</h2>
            <p className="muted">{t("storeDetailsHint")}</p>
            {!reviewingShopify && (
              <div className="info-box">
                <strong>{t("alreadyShopify")}</strong>
                <p>{t("importShopifyHint")}</p>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setStep(0);
                    setError("");
                    setNotice("");
                  }}
                >
                  {status.shopifyVerifiedAt
                    ? t("shopifyConnection")
                    : t("connectShopify")}{" "}
                  <span>→</span>
                </button>
              </div>
            )}
            {!reviewingShopify && <p className="small">{t("orManual")}</p>}
            <form
              onSubmit={(event) =>
                void submit(
                  event,
                  reviewingShopify && !status.shopifyConnectorActive
                    ? "merchant-and-sync"
                    : "merchant",
                  2,
                )
              }
            >
              <label>
                {t("storeName")}
                <input
                  name="storeName"
                  {...field("storeName")}
                  placeholder="Acme Studio"
                  required
                  maxLength={100}
                />
              </label>
              <label>
                {t("storefrontUrl")}
                <input
                  name="storefrontUrl"
                  type="url"
                  {...field("storefrontUrl")}
                  placeholder="https://yourstore.com"
                  required
                />
              </label>
              <div className="form-grid">
                <label>
                  {t("senderName")}
                  <input
                    name="senderName"
                    {...field("senderName")}
                    placeholder="The Acme team"
                    required
                  />
                </label>
                <label>
                  {t("senderEmail")}
                  <input
                    name="senderEmail"
                    type="email"
                    {...field("senderEmail")}
                    placeholder="hello@yourstore.com"
                    required
                  />
                  <small>{t("senderEmailHint")}</small>
                </label>
              </div>
              <label>
                {t("timezone")}
                <input
                  name="timezone"
                  {...field("timezone")}
                  placeholder="Asia/Shanghai"
                  required
                />
                <small>{t("timezoneHint")}</small>
              </label>
              <label>
                {t("logoUrl")} <span className="optional">{t("optional")}</span>
                <input
                  name="logoUrl"
                  type="url"
                  {...field("logoUrl")}
                  placeholder="https://yourstore.com/logo.png"
                />
                <small>{t("logoHint")}</small>
              </label>
              <label>
                {t("trackingBaseUrl")}{" "}
                <span className="optional">{t("optional")}</span>
                <input
                  name="trackingBaseUrl"
                  type="url"
                  value={merchant.trackingBaseUrl ?? ""}
                  onChange={(event) =>
                    setMerchant((current) => ({
                      ...current,
                      trackingBaseUrl: event.target.value,
                    }))
                  }
                  placeholder="https://email.yourbrand.com"
                />
                <small>{t("trackingBaseUrlHint")}</small>
              </label>
              <button className="primary" disabled={busy}>
                {busy
                  ? t("saving")
                  : reviewingShopify && !status.shopifyConnectorActive
                    ? t("saveStartSync")
                    : t("saveContinue")}{" "}
                <span>→</span>
              </button>
              {reviewingShopify && !status.shopifyConnectorActive && (
                <p className="muted small">
                  {t("importHistoryHint")}{" "}
                  {status.deliveryEnabled ? t("enabled") : t("paused")}.
                </p>
              )}
            </form>
          </section>
        )}
        {step === 2 && (
          <section>
            <p className="eyebrow">{t("deliverConfidence")}</p>
            <h2>{t("connectProvider")}</h2>
            <p className="muted">{t("resendHint")}</p>
            <div className="info-box">
              <strong>
                {status.deliveryEnabled
                  ? t("deliveryEnabled")
                  : t("deliveryPaused")}
              </strong>
              <p>{t("saveCredsNoSend")}</p>
            </div>
            <form onSubmit={(event) => void submit(event, "integrations", 3)}>
              <label>
                {t("resendApiKey")}{" "}
                <span className="optional">
                  {status.credentials.resendApiKey ? t("saved") : ""}
                </span>
                <input
                  name="resendApiKey"
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    status.credentials.resendApiKey
                      ? t("leaveBlankKeep")
                      : "re_…"
                  }
                />
              </label>
              <label>
                {t("resendWebhook")}{" "}
                <span className="optional">
                  {status.credentials.resendWebhookSecret
                    ? t("saved")
                    : t("optionalDuringSetup")}
                </span>
                <input
                  name="resendWebhookSecret"
                  type="password"
                  autoComplete="new-password"
                  placeholder="whsec_…"
                />
                <small>
                  {t("resendWebhookHint")}{" "}
                  <code>
                    {typeof window !== "undefined"
                      ? window.location.origin
                      : ""}
                    /api/resend/webhook
                  </code>
                  .
                </small>
              </label>
              <p className="muted small">{t("credsEncrypted")}</p>
              <button className="primary" disabled={busy}>
                {t("saveContinue")} <span>→</span>
              </button>
            </form>
          </section>
        )}
        {step === 0 && (
          <section>
            <p className="eyebrow">{t("connectCommerce")}</p>
            <h2>
              {status.shopifyVerifiedAt
                ? t("yourShopifyConnection")
                : t("connectShopifyStore")}
            </h2>
            <p className="muted">{t("oneSetupHint")}</p>
            {status.shopifyVerifiedAt && (
              <div className="info-box">
                <strong>{status.shopDomain}</strong>
                <p>
                  {status.shopifyConnectorActive
                    ? t("syncActive")
                    : t("connectedPaused")}
                </p>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => void action("connect-shopify", {})}
                >
                  {busy ? t("connecting") : t("reviewStoreDetails")}
                </button>
                {status.merchant && (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void action("shopify-sync", {
                        enabled: !status.shopifyConnectorActive,
                      })
                    }
                  >
                    {status.shopifyConnectorActive
                      ? t("pauseShopifySync")
                      : t("startShopifySync")}
                  </button>
                )}
                <p>
                  {t("historyNeverSends")}{" "}
                  {status.deliveryEnabled ? t("enabled") : t("paused")}.
                </p>
                {status.shopifySync && (
                  <div className="small">
                    <p>
                      {status.shopifySync.counts.customer ?? 0} {t("customers")}{" "}
                      · {status.shopifySync.counts.product ?? 0} {t("products")}{" "}
                      · {status.shopifySync.counts.order ?? 0} {t("orders")}
                    </p>
                    <p>
                      {t("initialImport")}:{" "}
                      {status.shopifySync.completed.length === 3
                        ? t("complete")
                        : status.shopifySync.completed.join(", ") ||
                          t("waitingWorker")}
                    </p>
                    <p>
                      {t("lastWebhook")}:{" "}
                      {status.shopifySync.lastWebhookAt
                        ? new Date(
                            status.shopifySync.lastWebhookAt,
                          ).toLocaleString()
                        : t("notReceived")}
                    </p>
                    <p>
                      {t("checkoutScan")}:{" "}
                      {status.shopifySync.lastRecoveryAt
                        ? new Date(
                            status.shopifySync.lastRecoveryAt,
                          ).toLocaleString()
                        : t("notRunYet")}
                    </p>
                    {status.shopifySync.failedJobs > 0 && (
                      <p className="error">
                        {status.shopifySync.failedJobs} {t("jobsRetry")}
                      </p>
                    )}
                    {status.shopifySync.error && (
                      <p className="error">{status.shopifySync.error}</p>
                    )}
                  </div>
                )}
              </div>
            )}
            <details
              className="shopify-connection"
              key={status.shopifyVerifiedAt ? "connected" : "new"}
              open={!status.shopifyVerifiedAt}
            >
              <summary>
                {status.shopifyVerifiedAt
                  ? t("connectionSettings")
                  : t("setUpShopifyApp")}
              </summary>
              <ShopifySetupGuide info={shopifySetup} clientId={clientId} />
              <form
                key={selectedStoreId || "store"}
                onSubmit={(event) => void submit(event, "connect-shopify")}
              >
                <label>
                  {t("shopifyDomain")}
                  <input
                    name="shopDomain"
                    placeholder="your-store.myshopify.com"
                    defaultValue={status.shopDomain ?? ""}
                    required
                    pattern="[a-zA-Z0-9][a-zA-Z0-9\-]*\.myshopify\.com"
                    readOnly={Boolean(status.shopifySync)}
                  />
                  <small>{t("domainHint")}</small>
                </label>
                <label>
                  {t("clientId")}
                  <input
                    name="shopifyClientId"
                    autoComplete="off"
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                    required={!status.credentials.shopifyClientId}
                    minLength={8}
                    maxLength={256}
                    placeholder={
                      status.credentials.shopifyClientId
                        ? t("savedLeaveBlank")
                        : t("fromAppSettings")
                    }
                  />
                </label>
                <label>
                  {t("clientSecret")}
                  <input
                    name="shopifyClientSecret"
                    type="password"
                    autoComplete="new-password"
                    required={!status.credentials.shopifyClientSecret}
                    minLength={16}
                    maxLength={512}
                    placeholder={
                      status.credentials.shopifyClientSecret
                        ? t("savedLeaveBlank")
                        : t("fromAppSettings")
                    }
                  />
                  <small>{t("encryptedBlankKeep")}</small>
                </label>
                <button className="primary" disabled={busy}>
                  {busy ? t("checkingImport") : t("connectStore")}{" "}
                  <span>→</span>
                </button>
                <p className="muted small">{t("sameOrgHint")}</p>
              </form>
            </details>
            {status.shopifyVerifiedAt && status.shopDomain && (
              <ShopifyStorefrontSetup shopDomain={status.shopDomain} />
            )}
            <button
              className="text-button"
              disabled={busy}
              onClick={() => {
                setStep(status.shopifyVerifiedAt && status.merchant ? 3 : 1);
                setReviewingShopify(false);
                setError("");
                setNotice("");
              }}
            >
              {status.shopifyVerifiedAt && status.merchant
                ? t("continueImages")
                : t("setupManual")}
            </button>
          </section>
        )}
        {step === 3 && (
          <section>
            <p className="eyebrow">{t("imageLibrary")}</p>
            <h2>{t("connectImageStorage")}</h2>
            <p className="muted">{t("cloudinaryHint")}</p>
            <div className="info-box">
              <strong>
                {[
                  "cloudinaryCloudName",
                  "cloudinaryApiKey",
                  "cloudinaryApiSecret",
                ].every((key) => status.credentials[key])
                  ? t("cloudinarySaved")
                  : t("uploadsNotConfigured")}
              </strong>
              <p>{t("cloudinaryFindHint")}</p>
              <a
                href="https://console.cloudinary.com/"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {t("openCloudinary")}
              </a>
            </div>
            <form onSubmit={(event) => void submit(event, "integrations", 4)}>
              <label>
                {t("cloudName")}{" "}
                <span className="optional">
                  {status.credentials.cloudinaryCloudName ? t("saved") : ""}
                </span>
                <input
                  name="cloudinaryCloudName"
                  autoComplete="off"
                  pattern="[a-z0-9_-]{1,128}"
                  placeholder={
                    status.credentials.cloudinaryCloudName
                      ? t("leaveBlankKeepCloud")
                      : t("cloudName")
                  }
                />
              </label>
              <label>
                {t("apiKey")}{" "}
                <span className="optional">
                  {status.credentials.cloudinaryApiKey ? t("saved") : ""}
                </span>
                <input
                  name="cloudinaryApiKey"
                  type="password"
                  autoComplete="new-password"
                  pattern="[0-9]{5,64}"
                  placeholder={
                    status.credentials.cloudinaryApiKey
                      ? t("leaveBlankKeepCloud")
                      : t("apiKey")
                  }
                />
              </label>
              <label>
                {t("apiSecret")}{" "}
                <span className="optional">
                  {status.credentials.cloudinaryApiSecret ? t("saved") : ""}
                </span>
                <input
                  name="cloudinaryApiSecret"
                  type="password"
                  autoComplete="new-password"
                  minLength={16}
                  maxLength={512}
                  placeholder={
                    status.credentials.cloudinaryApiSecret
                      ? t("leaveBlankKeepCloud")
                      : t("apiSecret")
                  }
                />
              </label>
              <p className="muted small">{t("firstUploadChecks")}</p>
              <button className="primary" disabled={busy}>
                {t("saveContinue")} <span>→</span>
              </button>
            </form>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => {
                setStep(4);
                setError("");
                setNotice("");
              }}
            >
              {t("skipImages")}
            </button>
          </section>
        )}
        {step === 4 && (
          <section>
            <p className="eyebrow">{t("nextChapter")}</p>
            <h2>{t("workspaceReady")}</h2>
            <p className="muted">{t("buildDrafts")}</p>
            <div className="checklist">
              <p>
                <span>{status.merchant ? "✓" : "○"}</span>{" "}
                {t("checkStoreSender")}
              </p>
              <p>
                <span>{status.credentials.resendApiKey ? "✓" : "○"}</span>{" "}
                {t("checkProvider")}
              </p>
              <p>
                <span>{status.shopifyVerifiedAt ? "✓" : "○"}</span>{" "}
                {t("checkShopifyVerified")}
              </p>
              <p>
                <span>{status.shopifyConnectorActive ? "✓" : "○"}</span>{" "}
                {t("checkShopifySync")}{" "}
                {status.shopifyConnectorActive ? t("active") : t("paused")}
              </p>
              <p>
                <span>
                  {[
                    "cloudinaryCloudName",
                    "cloudinaryApiKey",
                    "cloudinaryApiSecret",
                  ].every((key) => status.credentials[key])
                    ? "✓"
                    : "○"}
                </span>{" "}
                {t("checkImages")}
              </p>
            </div>
            {status.shopifyVerifiedAt && status.shopDomain && (
              <ShopifyStorefrontSetup shopDomain={status.shopDomain} />
            )}
            <div className="info-box">
              <strong>
                {status.deliveryEnabled ? t("liveSending") : t("sendingPaused")}
              </strong>
              <p>{t("enableAfterVerify")}</p>
              <label className="checkbox-label">
                <input id="confirmed-sender" type="checkbox" />{" "}
                {t("confirmSender")}
              </label>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void action("delivery", {
                    enabled: !status.deliveryEnabled,
                    confirmedSender: (
                      document.getElementById(
                        "confirmed-sender",
                      ) as HTMLInputElement
                    ).checked,
                  })
                }
              >
                {status.deliveryEnabled
                  ? t("pauseDelivery")
                  : t("enableDelivery")}
              </button>
            </div>
            <Link className="primary" href="/messaging">
              {t("openWorkspace")} <span>↗</span>
            </Link>
          </section>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="success">
            {notice}
          </p>
        )}
      </main>
    </div>
  );
}
