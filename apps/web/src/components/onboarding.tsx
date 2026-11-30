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

const steps = [
  "Shopify",
  "你的店铺",
  "邮件发送",
  "图片存储",
  "可以开始了",
];
export function Onboarding({
  initial,
  shopifySetup,
  initialStep = 0,
}: {
  initial: InstallationStatus;
  shopifySetup: ShopifySetupInfo;
  initialStep?: number;
}) {
  const [status, setStatus] = useState(initial),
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
    if (step !== 0 || !status.shopifyConnectorActive) return;
    const timer = setInterval(() => {
      void fetch("/api/onboarding")
        .then((r) => (r.ok ? r.json() : null))
        .then((s) => {
          if (s) setStatus(s);
        })
        .catch(() => undefined);
    }, 10000);
    return () => clearInterval(timer);
  }, [step, status.shopifyConnectorActive]);
  const field = (name: keyof MerchantSettings) => ({
    value: merchant[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setMerchant((current) => ({ ...current, [name]: event.target.value })),
  });
  async function action(name: string, value?: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: name, value }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      const refreshed = await fetch("/api/onboarding");
      if (!refreshed.ok)
        throw new Error("无法刷新设置状态。请重新加载页面以确认已保存的连接。");
      setStatus(await refreshed.json());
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
        setNotice(
          "店铺已连接。请核对下方导入的信息。发件人与 Logo 设置会保留。",
        );
      } else
        setNotice(
          name === "merchant-and-sync"
            ? "店铺信息已保存。Shopify 同步已开始。"
            : "设置已保存。",
        );
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "无法保存");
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
        <div>
          <p className="eyebrow">开始配置</p>
          <h1>
            客户沟通的
            <br />
            统一工作台。
          </h1>
          <p>你的店铺、你的受众、你的基础设施。</p>
        </div>
        <nav aria-label="设置步骤">
          {steps.map((name, index) => (
            <button
              key={name}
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
        <small>你可以随时回到这些设置。</small>
      </aside>
      <main className="setup-main">
        <div className="setup-top">
          <span>设置 / {String(step + 1).padStart(2, "0")}</span>
          <Link href="/messaging">进入工作台 ↗</Link>
        </div>
        {step === 1 && (
          <section>
            <p className="eyebrow">个性化</p>
            <h2>
              {reviewingShopify ? "核对店铺信息。" : "告诉我们你的店铺。"}
            </h2>
            <p className="muted">这些信息会用于个性化邮件。之后随时可改。</p>
            {!reviewingShopify && (
              <div className="info-box">
                <strong>已在使用 Shopify？</strong>
                <p>
                  可导入店铺名称、网址、时区与建议发件人。保存前请先核对。
                </p>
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
                    ? "Shopify 连接"
                    : "连接 Shopify"}{" "}
                  <span>→</span>
                </button>
              </div>
            )}
            {!reviewingShopify && (
              <p className="small">或在下方手动填写信息。</p>
            )}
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
                店铺名称
                <input
                  name="storeName"
                  {...field("storeName")}
                  placeholder="Acme Studio"
                  required
                  maxLength={100}
                />
              </label>
              <label>
                店铺网址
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
                  发件人名称
                  <input
                    name="senderName"
                    {...field("senderName")}
                    placeholder="The Acme team"
                    required
                  />
                </label>
                <label>
                  发件邮箱
                  <input
                    name="senderEmail"
                    type="email"
                    {...field("senderEmail")}
                    placeholder="hello@yourstore.com"
                    required
                  />
                  <small>
                    请使用已验证发信域名上的地址。Shopify
                    联系邮箱仅供参考。
                  </small>
                </label>
              </div>
              <label>
                时区
                <input
                  name="timezone"
                  {...field("timezone")}
                  placeholder="Pacific/Auckland"
                  required
                />
                <small>
                  例如 Pacific/Auckland、Asia/Shanghai 或 America/New_York。
                </small>
              </label>
              <label>
                Logo 网址 <span className="optional">可选</span>
                <input
                  name="logoUrl"
                  type="url"
                  {...field("logoUrl")}
                  placeholder="https://yourstore.com/logo.png"
                />
                <small>
                  如需邮件 Logo，请自行填写；不会从 Shopify 导入。
                </small>
              </label>
              <button className="primary" disabled={busy}>
                {busy
                  ? "保存中…"
                  : reviewingShopify && !status.shopifyConnectorActive
                    ? "保存并开始同步"
                    : "保存并继续"}{" "}
                <span>→</span>
              </button>
              {reviewingShopify && !status.shopifyConnectorActive && (
                <p className="muted small">
                  将导入客户、商品以及近 60 天订单。历史导入不会发信。新活动可触发已发布流程；邮件发送当前为
                  {status.deliveryEnabled ? "已启用" : "已暂停"}。
                </p>
              )}
            </form>
          </section>
        )}
        {step === 2 && (
          <section>
            <p className="eyebrow">稳定送达</p>
            <h2>连接你的邮件服务商。</h2>
            <p className="muted">
              Ermes 使用你的 Resend 账户。启用发送前，请先在 Resend
              验证发信域名。
            </p>
            <div className="info-box">
              <strong>
                {status.deliveryEnabled
                  ? "邮件发送已启用"
                  : "邮件发送已暂停"}
              </strong>
              <p>保存凭据不会自动开启发送。</p>
            </div>
            <form onSubmit={(event) => void submit(event, "integrations", 3)}>
              <label>
                Resend API 密钥{" "}
                <span className="optional">
                  {status.credentials.resendApiKey ? "已保存" : ""}
                </span>
                <input
                  name="resendApiKey"
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    status.credentials.resendApiKey
                      ? "留空以保留已保存的密钥"
                      : "re_…"
                  }
                />
              </label>
              <label>
                Resend Webhook 签名密钥{" "}
                <span className="optional">
                  {status.credentials.resendWebhookSecret
                    ? "已保存"
                    : "设置阶段可选"}
                </span>
                <input
                  name="resendWebhookSecret"
                  type="password"
                  autoComplete="new-password"
                  placeholder="whsec_…"
                />
                <small>
                  请在 Resend 配置将送达事件发送到{" "}
                  <code>
                    {typeof window !== "undefined"
                      ? window.location.origin
                      : ""}
                    /api/resend/webhook
                  </code>
                  。
                </small>
              </label>
              <p className="muted small">
                凭据会在存储前加密，之后不会再次显示。
              </p>
              <button className="primary" disabled={busy}>
                保存并继续 <span>→</span>
              </button>
            </form>
          </section>
        )}
        {step === 0 && (
          <section>
            <p className="eyebrow">连接电商</p>
            <h2>
              {status.shopifyVerifiedAt
                ? "你的 Shopify 连接。"
                : "连接你的 Shopify 店铺。"}
            </h2>
            <p className="muted">
              一次配置即可接入自有店铺。Ermes
              会检查权限并导入店铺信息，供你在同步前核对。
            </p>
            {status.shopifyVerifiedAt && (
              <div className="info-box">
                <strong>{status.shopDomain}</strong>
                <p>
                  {status.shopifyConnectorActive
                    ? "Shopify 同步进行中。"
                    : "已连接。同步已暂停。"}
                </p>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => void action("connect-shopify", {})}
                >
                  {busy ? "连接中…" : "核对店铺信息"}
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
                      ? "暂停 Shopify 同步"
                      : "开始 Shopify 同步"}
                  </button>
                )}
                <p>
                  历史导入不会发信。新活动可触发已发布流程。邮件发送当前为
                  {status.deliveryEnabled ? "已启用" : "已暂停"}。
                </p>
                {status.shopifySync && (
                  <div className="small">
                    <p>
                      {status.shopifySync.counts.customer ?? 0} 位客户 ·{" "}
                      {status.shopifySync.counts.product ?? 0} 件商品 ·{" "}
                      {status.shopifySync.counts.order ?? 0} 笔订单
                    </p>
                    <p>
                      初始导入：
                      {status.shopifySync.completed.length === 3
                        ? "已完成"
                        : status.shopifySync.completed.join(", ") ||
                          "等待 worker"}
                    </p>
                    <p>
                      最近 Webhook：
                      {status.shopifySync.lastWebhookAt
                        ? new Date(
                            status.shopifySync.lastWebhookAt,
                          ).toLocaleString()
                        : "尚未收到"}
                    </p>
                    <p>
                      结账扫描：
                      {status.shopifySync.lastRecoveryAt
                        ? new Date(
                            status.shopifySync.lastRecoveryAt,
                          ).toLocaleString()
                        : "尚未运行"}
                    </p>
                    {status.shopifySync.failedJobs > 0 && (
                      <p className="error">
                        有 {status.shopifySync.failedJobs}{" "}
                        个任务等待重试。请检查 Shopify 应用权限。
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
                  ? "连接设置与配置指南"
                  : "配置你的 Shopify 应用"}
              </summary>
              <ShopifySetupGuide info={shopifySetup} clientId={clientId} />
              <form onSubmit={(event) => void submit(event, "connect-shopify")}>
                <label>
                  Shopify 域名
                  <input
                    name="shopDomain"
                    placeholder="your-store.myshopify.com"
                    defaultValue={status.shopDomain ?? ""}
                    required
                    pattern="[a-zA-Z0-9][a-zA-Z0-9\-]*\.myshopify\.com"
                    readOnly={Boolean(status.shopifySync)}
                  />
                  <small>
                    可在 Shopify 的「设置 → 域名」中查看。
                  </small>
                </label>
                <label>
                  Client ID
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
                        ? "已保存 — 留空以保留"
                        : "来自 Shopify 应用的设置页"
                    }
                  />
                </label>
                <label>
                  Client secret
                  <input
                    name="shopifyClientSecret"
                    type="password"
                    autoComplete="new-password"
                    required={!status.credentials.shopifyClientSecret}
                    minLength={16}
                    maxLength={512}
                    placeholder={
                      status.credentials.shopifyClientSecret
                        ? "已保存 — 留空以保留"
                        : "来自 Shopify 应用的设置页"
                    }
                  />
                  <small>
                    存储前会加密。空白字段将保留已保存的凭据。
                  </small>
                </label>
                <button className="primary" disabled={busy}>
                  {busy ? "正在检查权限并导入…" : "连接店铺"} <span>→</span>
                </button>
                <p className="muted small">
                  一步完成权限检查与店铺信息导入。应用与店铺须属于同一
                  Shopify 组织。
                </p>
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
                ? "继续配置图片存储 →"
                : "先手动设置 →"}
            </button>
          </section>
        )}
        {step === 3 && (
          <section>
            <p className="eyebrow">图片库</p>
            <h2>连接图片存储。</h2>
            <p className="muted">
              使用你的 Cloudinary
              账户上传报名表单与邮件 Logo
              所需图片。更新或重启 Ermes 后图片仍可用。
            </p>
            <div className="info-box">
              <strong>
                {[
                  "cloudinaryCloudName",
                  "cloudinaryApiKey",
                  "cloudinaryApiSecret",
                ].every((key) => status.credentials[key])
                  ? "Cloudinary 凭据已保存"
                  : "尚未配置图片上传"}
              </strong>
              <p>
                请在 Cloudinary
                控制台查看 cloud name、API key 与 API
                secret。上传的图片将可公开访问。
              </p>
              <a
                href="https://console.cloudinary.com/"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                打开 Cloudinary 控制台 ↗
              </a>
            </div>
            <form onSubmit={(event) => void submit(event, "integrations", 4)}>
              <label>
                Cloud name{" "}
                <span className="optional">
                  {status.credentials.cloudinaryCloudName ? "已保存" : ""}
                </span>
                <input
                  name="cloudinaryCloudName"
                  autoComplete="off"
                  pattern="[a-z0-9_-]{1,128}"
                  placeholder={
                    status.credentials.cloudinaryCloudName
                      ? "留空以保留已保存的 cloud name"
                      : "你的 Cloudinary cloud name"
                  }
                />
              </label>
              <label>
                API key{" "}
                <span className="optional">
                  {status.credentials.cloudinaryApiKey ? "已保存" : ""}
                </span>
                <input
                  name="cloudinaryApiKey"
                  type="password"
                  autoComplete="new-password"
                  pattern="[0-9]{5,64}"
                  placeholder={
                    status.credentials.cloudinaryApiKey
                      ? "留空以保留已保存的密钥"
                      : "Cloudinary API key"
                  }
                />
              </label>
              <label>
                API secret{" "}
                <span className="optional">
                  {status.credentials.cloudinaryApiSecret ? "已保存" : ""}
                </span>
                <input
                  name="cloudinaryApiSecret"
                  type="password"
                  autoComplete="new-password"
                  minLength={16}
                  maxLength={512}
                  placeholder={
                    status.credentials.cloudinaryApiSecret
                      ? "留空以保留已保存的密钥"
                      : "Cloudinary API secret"
                  }
                />
              </label>
              <p className="muted small">
                凭据会在存储前加密。空白字段保留已保存值。首次上传会校验连接。
              </p>
              <button className="primary" disabled={busy}>
                保存并继续 <span>→</span>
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
              暂时跳过 — 使用已有图片网址 →
            </button>
          </section>
        )}
        {step === 4 && (
          <section>
            <p className="eyebrow">下一步</p>
            <h2>工作台已就绪，可以开始探索。</h2>
            <p className="muted">
              创建模板、整理订阅者并设计第一个流程。一切默认从草稿开始。
            </p>
            <div className="checklist">
              <p>
                <span>{status.merchant ? "✓" : "○"}</span> 店铺与发件人信息
              </p>
              <p>
                <span>{status.credentials.resendApiKey ? "✓" : "○"}</span>{" "}
                邮件服务商凭据
              </p>
              <p>
                <span>{status.shopifyVerifiedAt ? "✓" : "○"}</span> Shopify
                凭据已验证
              </p>
              <p>
                <span>{status.shopifyConnectorActive ? "✓" : "○"}</span> Shopify
                同步
                {status.shopifyConnectorActive ? "进行中" : "已暂停"}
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
                图片存储凭据
              </p>
            </div>
            {status.shopifyVerifiedAt && status.shopDomain && (
              <ShopifyStorefrontSetup shopDomain={status.shopDomain} />
            )}
            <div className="info-box">
              <strong>
                {status.deliveryEnabled
                  ? "正式发信已启用"
                  : "发信已暂停"}
              </strong>
              <p>
                仅在 Resend
                发信域名验证通过后启用。之后已发布流程与已排期活动可发送真实邮件。
              </p>
              <label className="checkbox-label">
                <input id="confirmed-sender" type="checkbox" />{" "}
                我已在 Resend 验证发件域名。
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
                  ? "暂停邮件发送"
                  : "启用邮件发送"}
              </button>
            </div>
            <Link className="primary" href="/messaging">
              打开工作台 <span>↗</span>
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
