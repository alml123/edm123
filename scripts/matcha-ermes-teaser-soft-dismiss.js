/**
 * Matchá storefront bridge: soft-dismiss → teaser only for the Auckland calendar day.
 *
 * Live `ermes-the-matcha-9` welcome-popup.js has in-session keepTeaser but lacks
 * `soft-dismiss-day` / Pacific/Auckland persistence, so other pages auto-reopen
 * the full modal. This theme asset mirrors the AML NZ bridge until
 * `shopify app deploy --config matcha` ships tip soft-dismiss-day into the
 * Matchá welcome-popup extension (then this file can be removed from theme.liquid).
 *
 * Publish: `npx tsx scripts/matcha-publish-teaser-soft-dismiss.ts`
 * Manual: Theme editor → Assets → upload this file, then in layout/theme.liquid
 * before </body>:
 *   <script src="{{ 'ermes-teaser-soft-dismiss.js' | asset_url }}" defer></script>
 */
(() => {
  const CLOSED_RE = /^ermes-welcome-popup:.+:closed-until$/;
  const SOFT_DAY_FALLBACK = "ermes-teaser-soft-dismiss:soft-day";
  const MIGRATION_KEY = "ermes-teaser-soft-dismiss:v2-daily";

  const aucklandDay = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Pacific/Auckland",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

  const clearClosedCooldown = () => {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && CLOSED_RE.test(key)) keys.push(key);
      }
      keys.forEach((key) => localStorage.removeItem(key));
    } catch (_) {}
  };

  const stampSoftDayFromClosedKeys = () => {
    try {
      const day = aucklandDay();
      localStorage.setItem(SOFT_DAY_FALLBACK, day);
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key) continue;
        const m = key.match(/^(ermes-welcome-popup:.+):closed-until$/);
        if (m) localStorage.setItem(`${m[1]}:soft-dismiss-day`, day);
      }
      // Also stamp the live Matchá form key even if closed-until was never set
      // (soft-dismiss path on ermes-the-matcha-9 does not write closed-until).
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key) continue;
        const m = key.match(/^(ermes-welcome-popup:form_[^:]+):/);
        if (m) localStorage.setItem(`${m[1]}:soft-dismiss-day`, day);
      }
      localStorage.setItem(
        "ermes-welcome-popup:form_e3f23adf887fd76dbed20722:soft-dismiss-day",
        day,
      );
    } catch (_) {}
  };

  const isSoftDismissedToday = () => {
    try {
      const day = aucklandDay();
      if (localStorage.getItem(SOFT_DAY_FALLBACK) === day) return true;
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (
          key &&
          /^ermes-welcome-popup:.+:soft-dismiss-day$/.test(key) &&
          localStorage.getItem(key) === day
        ) {
          return true;
        }
      }
    } catch (_) {}
    return false;
  };

  const teaserEl = () =>
    document.querySelector(
      "aside.ermes-welcome-teaser, [data-ermes-welcome-teaser]",
    );
  const rootEl = () => document.querySelector("[data-ermes-welcome]");

  let intentionalOpen = false;

  const promoteFormCss = () => {
    const root = rootEl();
    if (!(root instanceof HTMLElement)) return;
    root.querySelectorAll("style").forEach((style) => {
      if (!(style instanceof HTMLStyleElement)) return;
      if (style.dataset.ermesTeaserSoftCss === "1") return;
      style.dataset.ermesTeaserSoftCss = "1";
      document.head.append(style);
    });
  };

  const showTeaser = () => {
    const teaser = teaserEl();
    const root = rootEl();
    if (!(teaser instanceof HTMLElement) || !(root instanceof HTMLElement))
      return;
    const content = teaser.querySelector("[data-ermes-welcome-teaser-content]");
    if (!(content instanceof HTMLElement) || !content.childElementCount) return;
    if (
      content.querySelector(
        ".tm-teaser, .aml-nz-teaser, [data-ermes-teaser-rail]",
      )
    ) {
      teaser.dataset.ermesTeaserLayout = "left-rail";
    }
    clearClosedCooldown();
    teaser.hidden = false;
  };

  const hidePopupKeepTeaser = () => {
    const root = rootEl();
    if (!(root instanceof HTMLElement)) return;
    root.hidden = true;
    document.documentElement.classList.remove("ermes-welcome-open");
    showTeaser();
  };

  const suppressAutoOpenIfNeeded = () => {
    if (intentionalOpen) return;
    if (!isSoftDismissedToday()) return;
    const root = rootEl();
    if (!(root instanceof HTMLElement)) return;
    if (!root.hidden) hidePopupKeepTeaser();
    else showTeaser();
  };

  const openFromTeaser = () => {
    const root = rootEl();
    const teaser = teaserEl();
    if (!(root instanceof HTMLElement)) return;
    intentionalOpen = true;
    if (teaser instanceof HTMLElement) teaser.hidden = true;
    root.hidden = false;
    document.documentElement.classList.add("ermes-welcome-open");
    const email = root.querySelector('input[name="email"]');
    if (email instanceof HTMLElement) email.focus();
  };

  const afterSoftClose = () => {
    window.setTimeout(() => {
      const root = rootEl();
      if (!(root instanceof HTMLElement) || !root.hidden) return;
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (
            key &&
            /^ermes-welcome-popup:.+:submitted$/.test(key) &&
            localStorage.getItem(key)
          ) {
            return;
          }
        }
      } catch (_) {}
      intentionalOpen = false;
      stampSoftDayFromClosedKeys();
      clearClosedCooldown();
      showTeaser();
    }, 0);
  };

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-ermes-welcome-teaser-dismiss]")) return;

      const teaser = target.closest(
        "aside.ermes-welcome-teaser, [data-ermes-welcome-teaser]",
      );
      if (teaser instanceof HTMLElement && !teaser.hidden) {
        if (
          target.closest("[data-ermes-welcome-teaser-open]") ||
          target.closest(".tm-teaser") ||
          target.closest(".aml-nz-teaser") ||
          target.closest("[data-ermes-teaser-rail]")
        ) {
          event.preventDefault();
          event.stopPropagation();
          openFromTeaser();
          return;
        }
      }

      if (
        target.closest(
          "[data-ermes-welcome-close-button], [data-ermes-welcome-backdrop], [data-ermes-welcome-dismiss]",
        )
      ) {
        afterSoftClose();
      }
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") afterSoftClose();
  });

  const boot = () => {
    promoteFormCss();
    try {
      if (!localStorage.getItem(MIGRATION_KEY)) {
        clearClosedCooldown();
        localStorage.setItem(MIGRATION_KEY, "1");
      }
    } catch (_) {}

    const root = rootEl();
    if (root instanceof HTMLElement) {
      new MutationObserver(() => {
        suppressAutoOpenIfNeeded();
      }).observe(root, {
        attributes: true,
        attributeFilter: ["hidden"],
        childList: true,
        subtree: true,
      });
    }

    let tries = 0;
    const tick = () => {
      tries += 1;
      promoteFormCss();
      suppressAutoOpenIfNeeded();
      const current = rootEl();
      const teaser = teaserEl();
      const content =
        teaser && teaser.querySelector("[data-ermes-welcome-teaser-content]");
      if (
        content &&
        content.childElementCount &&
        current instanceof HTMLElement
      ) {
        if (isSoftDismissedToday()) {
          if (!current.hidden) hidePopupKeepTeaser();
          else showTeaser();
          return;
        }
        if (current.hidden && teaser.hidden) showTeaser();
        return;
      }
      if (tries < 60) window.setTimeout(tick, 250);
    };
    window.setTimeout(tick, 200);

    const until = Date.now() + 15000;
    const pulse = () => {
      suppressAutoOpenIfNeeded();
      if (Date.now() < until) window.setTimeout(pulse, 150);
    };
    pulse();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
