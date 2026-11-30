"use client";

import { useEffect, useState } from "react";

export type UiLocale = "zh" | "en";

export function useDocumentLocale(): UiLocale {
  const [locale, setLocale] = useState<UiLocale>("zh");
  useEffect(() => {
    const sync = () => {
      const lang = document.documentElement.lang || "zh-CN";
      setLocale(lang.toLowerCase().startsWith("zh") ? "zh" : "en");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"],
    });
    return () => observer.disconnect();
  }, []);
  return locale;
}
