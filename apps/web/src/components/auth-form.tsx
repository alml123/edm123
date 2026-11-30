"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PreferenceControls, usePreferences } from "@/lib/preferences";

export function AuthForm({
  setup = false,
  requireSetupKey = false,
}: {
  setup?: boolean;
  requireSetupKey?: boolean;
}) {
  const { t } = usePreferences();
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch(`/api/auth/${setup ? "setup" : "login"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      router.push(setup ? "/onboarding" : "/messaging");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : t("signInFailed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-card">
        <a className="wordmark" href="/">
          ermes<span>↗</span>
        </a>
        <PreferenceControls />
        <p className="eyebrow">{t("brandTagline")}</p>
        <h1>{setup ? t("createOwner") : t("welcomeBack")}</h1>
        <p className="muted">
          {setup ? t("setupOwnerHint") : t("signInHint")}
        </p>
        <form onSubmit={submit}>
          {setup && requireSetupKey && (
            <label>
              {t("setupKey")}
              <input
                name="setupToken"
                type="password"
                autoComplete="off"
                required
              />
              <small>{t("setupKeyHint")}</small>
            </label>
          )}
          <label>
            {t("email")}
            <input
              name="email"
              type="email"
              autoComplete="username"
              placeholder="you@yourstore.com"
              required
            />
          </label>
          <label>
            {t("password")}
            <input
              name="password"
              type="password"
              autoComplete={setup ? "new-password" : "current-password"}
              minLength={12}
              maxLength={128}
              required
            />
            <small>{t("passwordHint")}</small>
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy
              ? t("pleaseWait")
              : setup
                ? t("createWorkspace")
                : t("signIn")}
            <span>→</span>
          </button>
        </form>
        <a className="source-link" href="https://github.com/giaggiola/Ermes">
          {t("sourceAgpl")}
        </a>
      </div>
    </main>
  );
}
