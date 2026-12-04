import { createHmac, timingSafeEqual } from "node:crypto";

const SKIP_HREF =
  /^(mailto:|tel:|#|\{\{)|unsubscribe|preferences|\/api\/t\/|list-manage|fonts\.googleapis\.com|fonts\.gstatic\.com|\.css(\?|$)/i;

/** HMAC over `k + "\n" + u` for click-redirect integrity (base64url). */
export function signClickRedirect(
  secret: string,
  trackingKey: string,
  destinationUrl: string,
): string {
  return createHmac("sha256", secret)
    .update(`${trackingKey}\n${destinationUrl}`)
    .digest("base64url");
}

export function verifyClickRedirect(
  secret: string,
  trackingKey: string,
  destinationUrl: string,
  signature: string,
): boolean {
  if (!secret || !trackingKey || !destinationUrl || !signature) return false;
  try {
    const expected = Buffer.from(
      signClickRedirect(secret, trackingKey, destinationUrl),
    );
    const actual = Buffer.from(signature);
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  } catch {
    return false;
  }
}

/**
 * Inject Ermes-hosted open pixel + click redirects so engagement does not
 * depend solely on Resend webhook subscriptions / open-tracking settings.
 * Click URLs include `s=HMAC(secret, k+"\n"+u)` when signingSecret is set.
 */
export function injectEmailEngagementTracking(
  html: string,
  input: {
    clickBaseUrl: string;
    openUrl: string;
    trackingKey: string;
    signingSecret?: string;
  },
): string {
  if (!html || !input.trackingKey) return html;
  const key = encodeURIComponent(input.trackingKey);
  let out = html.replace(
    /href=(["'])(https?:\/\/[^"']+)\1/gi,
    (full, quote: string, url: string) => {
      if (SKIP_HREF.test(url)) return full;
      const signature = input.signingSecret
        ? signClickRedirect(input.signingSecret, input.trackingKey, url)
        : "";
      const tracked = `${input.clickBaseUrl}?k=${key}&u=${encodeURIComponent(url)}${
        signature ? `&s=${encodeURIComponent(signature)}` : ""
      }`;
      return `href=${quote}${tracked}${quote}`;
    },
  );
  const pixel = `<img src="${input.openUrl}${input.openUrl.includes("?") ? "&" : "?"}k=${key}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;overflow:hidden;" />`;
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, `${pixel}</body>`);
  } else {
    out += pixel;
  }
  return out;
}
