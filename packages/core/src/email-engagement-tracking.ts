const SKIP_HREF =
  /^(mailto:|tel:|#|\{\{)|unsubscribe|preferences|\/api\/t\/|list-manage|mailto:/i;

/**
 * Inject Ermes-hosted open pixel + click redirects so engagement does not
 * depend solely on Resend webhook subscriptions / open-tracking settings.
 */
export function injectEmailEngagementTracking(
  html: string,
  input: {
    clickBaseUrl: string;
    openUrl: string;
    trackingKey: string;
  },
): string {
  if (!html || !input.trackingKey) return html;
  const key = encodeURIComponent(input.trackingKey);
  let out = html.replace(
    /href=(["'])(https?:\/\/[^"']+)\1/gi,
    (full, quote: string, url: string) => {
      if (SKIP_HREF.test(url)) return full;
      const tracked = `${input.clickBaseUrl}?k=${key}&u=${encodeURIComponent(url)}`;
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
