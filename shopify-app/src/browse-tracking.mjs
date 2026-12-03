/** Fire product.viewed for known shoppers (logged-in or recovery identity). */
export function createBrowseTracking({ window, document, fetch }) {
  const storageKey = "ermes-messaging:recovery-identity";
  const allowed = () =>
    window.Shopify?.customerPrivacy?.marketingAllowed?.() === true;

  const identity = () => {
    try {
      return window.localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  };

  async function track() {
    if (!allowed()) return;
    const meta = document.querySelector("[data-ermes-browse-product]");
    if (!meta) return;
    const productId = meta.getAttribute("data-product-id");
    if (!productId) return;
    const email = meta.getAttribute("data-customer-email") || undefined;
    const token = identity();
    if (!email && !token) return;

    try {
      await fetch("/apps/ermes/product/viewed", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email || undefined,
          identity_token: token || undefined,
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
      void track();
    },
  };
}
