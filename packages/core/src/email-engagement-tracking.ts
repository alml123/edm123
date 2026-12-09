const SKIP_HREF =
  /^(mailto:|tel:|#|\{\{)|unsubscribe|preferences|\/api\/t\/|list-manage|mailto:/i;

/** Undo HTML attribute escaping so the redirect target is the real URL. */
function decodeHrefEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&#0*38;/g, "&")
    .replace(/&#x0*26;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'");
}

function escapeHrefAttribute(value: string): string {
  return value.replace(/&/g, "&amp;");
}

/**
 * Inject Ermes-hosted open pixel + click redirects so engagement does not
 * depend solely on Resend webhook subscriptions / open-tracking settings.
 *
 * - The pixel goes right after `<body>` so Gmail's ~102 KB clipping does not
 *   drop it (a pixel at the end of a clipped email never loads).
 * - Link targets are entity-decoded before encoding, so `?a=1&amp;b=2`
 *   redirects to `?a=1&b=2` instead of a broken `amp;b` parameter.
 * - When `signClickUrl` is given, every click URL carries `s=<signature>` so
 *   the redirect endpoint can refuse forged destinations.
 */
export function injectEmailEngagementTracking(
  html: string,
  input: {
    clickBaseUrl: string;
    openUrl: string;
    trackingKey: string;
    signClickUrl?: (trackingKey: string, destinationUrl: string) => string;
  },
): string {
  if (!html || !input.trackingKey) return html;
  const key = encodeURIComponent(input.trackingKey);
  // Only real links (<a>/<area>) are wrapped. A bare href= match also caught
  // <link href> stylesheets (Google Fonts), which mail clients fetch on
  // render: that logged fake clicks and routed CSS through the redirect.
  let out = html.replace(/<(?:a|area)\b[^>]*>/gi, (tag: string) =>
    tag.replace(
      /(\s)href=(["'])(https?:\/\/[^"']+)\2/i,
      (full, space: string, quote: string, rawUrl: string) => {
        if (SKIP_HREF.test(rawUrl)) return full;
        const url = decodeHrefEntities(rawUrl);
        let tracked = `${input.clickBaseUrl}?k=${key}&u=${encodeURIComponent(url)}`;
        if (input.signClickUrl) {
          tracked += `&s=${encodeURIComponent(input.signClickUrl(input.trackingKey, url))}`;
        }
        return `${space}href=${quote}${escapeHrefAttribute(tracked)}${quote}`;
      },
    ),
  );
  const openSrc = `${input.openUrl}${input.openUrl.includes("?") ? "&" : "?"}k=${key}`;
  const pixel = `<img src="${escapeHrefAttribute(openSrc)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;overflow:hidden;" />`;
  const bodyOpen = /<body\b[^>]*>/i.exec(out);
  if (bodyOpen) {
    const at = bodyOpen.index + bodyOpen[0].length;
    out = `${out.slice(0, at)}${pixel}${out.slice(at)}`;
  } else {
    out = `${pixel}${out}`;
  }
  return out;
}
