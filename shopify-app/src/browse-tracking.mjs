/**
 * Fire product.viewed for known shoppers so browse-abandonment flows can run.
 *
 * A shopper is "known" when the server can verify who they are: logged in
 * (Shopify's app proxy signs the customer id), a cart-recovery identity, or
 * an `ermes_id` carried from a click in one of the store's own emails. The
 * page never sends a raw email address; the server resolves identity itself.
 */
export const CLICK_IDENTITY_KEY = "ermes-messaging:email-identity";
const RECOVERY_IDENTITY_KEY = "ermes-messaging:recovery-identity";

export function createBrowseTracking({ window, document, fetch }) {
  const allowed = () =>
    window.Shopify?.customerPrivacy?.marketingAllowed?.() === true;

  const read = (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  /** Keep `ermes_id` from an email click, then tidy it out of the address bar. */
  function captureClickIdentity() {
    let url;
    try {
      url = new URL(window.location.href);
    } catch {
      return null;
    }
    const token = url.searchParams.get("ermes_id");
    if (!token) return null;
    if (/^[A-Za-z0-9_-]{4,300}\.\d+\.[a-f0-9]{32}$/.test(token) && allowed()) {
      try {
        window.localStorage.setItem(CLICK_IDENTITY_KEY, token);
      } catch {
        /* Storage is optional. */
      }
    }
    try {
      url.searchParams.delete("ermes_id");
      window.history?.replaceState?.(window.history.state, "", url.toString());
    } catch {
      /* Cosmetic only. */
    }
    return token;
  }

  async function track(clickToken) {
    if (!allowed()) return;
    const meta = document.querySelector("[data-ermes-browse-product]");
    if (!meta) return;
    const productId = meta.getAttribute("data-product-id");
    if (!productId) return;
    const loggedIn = meta.getAttribute("data-customer-logged-in") === "true";
    const recovery = read(RECOVERY_IDENTITY_KEY);
    const click = clickToken || read(CLICK_IDENTITY_KEY);
    if (!loggedIn && !recovery && !click) return;

    try {
      await fetch("/apps/ermes/product/viewed", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identity_token: recovery || undefined,
          click_token: click || undefined,
          product_id: productId,
          product_title: meta.getAttribute("data-product-title") || undefined,
          variant_id: meta.getAttribute("data-variant-id") || undefined,
        }),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      /* Browse tracking must never interrupt shopping. */
    }
  }

  return {
    start() {
      const clickToken = allowed() ? captureClickIdentity() : null;
      void track(clickToken);
    },
    captureClickIdentity,
    track,
  };
}
