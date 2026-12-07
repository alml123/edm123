"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { messages, type Locale, type MessageKey } from "./i18n/messages";

export type ThemeMode = "light" | "dark" | "system";

type PreferencesValue = {
  locale: Locale;
  theme: ThemeMode;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemeMode) => void;
  t: (key: MessageKey) => string;
};

const LOCALE_KEY = "ermes.locale";
const THEME_KEY = "ermes.theme";

const PreferencesContext = createContext<PreferencesValue | null>(null);

function readLocale(): Locale {
  if (typeof window === "undefined") return "zh";
  try {
    const value = window.localStorage.getItem(LOCALE_KEY);
    return value === "en" || value === "zh" ? value : "zh";
  } catch {
    return "zh";
  }
}

function readTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "light" || value === "dark" || value === "system"
      ? value
      : "system";
  } catch {
    return "system";
  }
}

function resolveDark(theme: ThemeMode) {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  root.classList.toggle("dark", resolveDark(theme));
  root.style.colorScheme = resolveDark(theme) ? "dark" : "light";
}

function applyLocale(locale: Locale) {
  document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("zh");
  const [theme, setThemeState] = useState<ThemeMode>("system");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const nextLocale = readLocale();
    const nextTheme = readTheme();
    setLocaleState(nextLocale);
    setThemeState(nextTheme);
    applyLocale(nextLocale);
    applyTheme(nextTheme);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [ready, theme]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    applyLocale(next);
    try {
      window.localStorage.setItem(LOCALE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (key: MessageKey) =>
      messages[locale][key] ?? messages.en[key] ?? String(key),
    [locale],
  );

  const value = useMemo(
    () => ({ locale, theme, setLocale, setTheme, t }),
    [locale, setLocale, setTheme, t, theme],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) {
    throw new Error("usePreferences must be used within PreferencesProvider");
  }
  return value;
}

export function PreferenceControls({ compact = false }: { compact?: boolean }) {
  const { locale, theme, setLocale, setTheme, t } = usePreferences();
  return (
    <div className={compact ? "pref-controls compact" : "pref-controls"}>
      <label>
        <span>{t("language")}</span>
        <select
          aria-label={t("language")}
          value={locale}
          onChange={(event) => setLocale(event.target.value as Locale)}
        >
          <option value="zh">{t("langZh")}</option>
          <option value="en">{t("langEn")}</option>
        </select>
      </label>
      <label>
        <span>{t("theme")}</span>
        <select
          aria-label={t("theme")}
          value={theme}
          onChange={(event) => setTheme(event.target.value as ThemeMode)}
        >
          <option value="light">{t("themeLight")}</option>
          <option value="dark">{t("themeDark")}</option>
          <option value="system">{t("themeSystem")}</option>
        </select>
      </label>
    </div>
  );
}

/**
 * One-click language and light/dark switches for the workspace header, so
 * both are visible on every page without opening the sidebar selects.
 */
export function QuickPreferenceToggles() {
  const { locale, theme, setLocale, setTheme, t } = usePreferences();
  const [dark, setDark] = useState(theme === "dark");
  useEffect(() => {
    setDark(theme === "system" ? resolveDark(theme) : theme === "dark");
  }, [theme]);
  return (
    <div className="quick-prefs">
      <div
        className="quick-prefs-segment"
        role="group"
        aria-label={t("language")}
      >
        <button
          type="button"
          aria-pressed={locale === "zh"}
          onClick={() => setLocale("zh")}
        >
          中
        </button>
        <button
          type="button"
          aria-pressed={locale === "en"}
          onClick={() => setLocale("en")}
        >
          EN
        </button>
      </div>
      <button
        type="button"
        className="quick-prefs-theme"
        aria-label={dark ? t("themeLight") : t("themeDark")}
        title={dark ? t("themeLight") : t("themeDark")}
        onClick={() => setTheme(dark ? "light" : "dark")}
      >
        {dark ? "☀" : "☾"}
      </button>
    </div>
  );
}
