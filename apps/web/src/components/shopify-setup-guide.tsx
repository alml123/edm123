"use client";

import { useState } from "react";
import { usePreferences } from "@/lib/preferences";

export type ShopifySetupInfo = {
  origin: string;
  httpsConfigured: boolean;
  appUrl: string;
  scopes: string;
  apiVersion: string;
};

export function ShopifySetupGuide({
  info,
  clientId,
}: {
  info: ShopifySetupInfo;
  clientId: string;
}) {
  const { t } = usePreferences();
  const [message, setMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(`${label} ${t("copied")}`);
    } catch {
      setMessage(t("copyFallback"));
    }
  }
  async function download() {
    setDownloading(true);
    setMessage("");
    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "shopify-app-config",
          value: { clientId },
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      const url = URL.createObjectURL(
        new Blob([result.configuration], { type: "text/plain" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "shopify.app.toml";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(t("downloaded"));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : t("couldNotDownload"),
      );
    } finally {
      setDownloading(false);
    }
  }
  return (
    <div className="shopify-guide">
      <ol>
        <li>
          <strong>{t("createAppTitle")}</strong>
          <p>{t("createAppBody")}</p>
          <a href="https://dev.shopify.com/" target="_blank" rel="noreferrer">
            {t("openDevDashboard")}
          </a>
        </li>
        <li>
          <strong>{t("configureRelease")}</strong>
          <p>{t("configureReleaseBody")}</p>
          <details className="shopify-settings">
            <summary>{t("appSettings")}</summary>
            <div className="setup-copy-field">
              <label htmlFor="shopify-app-url">{t("appUrl")}</label>
              <button
                type="button"
                onClick={() => void copy(info.appUrl, t("appUrl"))}
              >
                {t("copyUrl")}
              </button>
              <input
                id="shopify-app-url"
                value={info.appUrl}
                readOnly
                onFocus={(event) => event.target.select()}
              />
            </div>
            <div className="setup-copy-field">
              <label htmlFor="shopify-app-scopes">{t("accessScopes")}</label>
              <button
                type="button"
                onClick={() => void copy(info.scopes, t("accessScopes"))}
              >
                {t("copyScopes")}
              </button>
              <textarea
                id="shopify-app-scopes"
                value={info.scopes}
                rows={4}
                readOnly
                onFocus={(event) => event.target.select()}
              />
            </div>
            <p>
              {t("webhooksApi")}: <code>{info.apiVersion}</code>.{" "}
              {t("protectedData")}
            </p>
            <p>{t("publishExtension")}</p>
            <button
              className="secondary"
              type="button"
              disabled={downloading}
              onClick={() => void download()}
            >
              {downloading ? t("preparing") : t("downloadConfig")}
            </button>
            <p>{t("downloadUsesClientId")}</p>
            {!info.httpsConfigured && <p>{t("localAddressHint")}</p>}
            <a
              href="https://github.com/giaggiola/Ermes/blob/main/docs/shopify.md#3-publish-the-app-configuration-and-extension"
              target="_blank"
              rel="noreferrer"
            >
              {t("publishingGuide")}
            </a>
            {message && <p role="status">{message}</p>}
          </details>
        </li>
        <li>
          <strong>{t("installCopyCreds")}</strong>
          <p>{t("installCopyBody")}</p>
        </li>
      </ol>
    </div>
  );
}

export function ShopifyStorefrontSetup({ shopDomain }: { shopDomain: string }) {
  const { t } = usePreferences();
  return (
    <div className="info-box">
      <strong>{t("nextStorefrontForms")}</strong>
      <p>
        {t("publishFormsHint")}{" "}
        <a
          href="https://github.com/giaggiola/Ermes/blob/main/docs/shopify.md#3-publish-the-app-configuration-and-extension"
          target="_blank"
          rel="noreferrer"
        >
          {t("publishingGuide")}
        </a>
      </p>
      <p>{t("themeEditorHint")}</p>
      <a
        className="secondary"
        href={`https://${shopDomain}/admin/themes/current/editor?context=apps`}
        target="_blank"
        rel="noreferrer"
      >
        {t("openThemeEditor")}
      </a>
    </div>
  );
}
