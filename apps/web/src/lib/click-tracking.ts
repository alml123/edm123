import { listStores } from "@ermes/db";

const TRUSTED_HOSTS_TTL_MS = 5 * 60_000;
let trustedHostsCache: { at: number; hosts: string[] } | null = null;

function hostOf(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    return new URL(value.includes("://") ? value : `https://${value}`).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Brand hosts every store owns: storefront, myshopify domain, sender domain. */
export async function trustedRedirectHosts(): Promise<string[]> {
  if (
    trustedHostsCache &&
    Date.now() - trustedHostsCache.at < TRUSTED_HOSTS_TTL_MS
  ) {
    return trustedHostsCache.hosts;
  }
  const hosts = new Set<string>();
  for (const store of await listStores()) {
    const merchant = store.merchant;
    for (const candidate of [
      hostOf(store.shopDomain),
      hostOf(merchant?.storefrontUrl),
      hostOf(merchant?.senderEmail?.split("@")[1]),
    ]) {
      if (candidate) hosts.add(candidate);
    }
  }
  trustedHostsCache = { at: Date.now(), hosts: [...hosts] };
  return trustedHostsCache.hosts;
}

export function isTrustedHost(target: string, trusted: string[]): boolean {
  const host = hostOf(target);
  if (!host) return false;
  return trusted.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`),
  );
}

/** Heuristics only; stored on the event so reports can exclude machine traffic. */
export type EngagementMachine = "apple_mpp" | "prefetch" | "security_scanner";

/**
 * Mailbox providers (mostly Gmail) fetch the open pixel and scan links the
 * moment an email lands. Nobody reads an email within 10s of it being sent,
 * so engagement inside this window is machine traffic.
 */
export const PREFETCH_WINDOW_MS = 10_000;

export function classifyEngagementClient(
  request: Request,
  sentAt?: string | null,
  now = Date.now(),
): {
  user_agent?: string;
  machine?: EngagementMachine;
} {
  const ua = request.headers.get("user-agent") ?? "";
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() ?? "";
  const result: {
    user_agent?: string;
    machine?: EngagementMachine;
  } = {};
  if (ua) result.user_agent = ua.slice(0, 300);
  if (
    /barracuda|mimecast|proofpoint|safelinks|microsoft office|bingpreview|symantec|trendmicro|forcepoint|headlesschrome|python-requests|curl\//i.test(
      ua,
    )
  ) {
    result.machine = "security_scanner";
  } else if (ua === "Mozilla/5.0" || /^17\./.test(ip)) {
    // Apple Mail Privacy Protection prefetches images from Apple's 17.0.0.0/8.
    result.machine = "apple_mpp";
  }
  if (result.machine !== "security_scanner" && sentAt) {
    const sent = Date.parse(sentAt);
    if (Number.isFinite(sent) && now - sent < PREFETCH_WINDOW_MS) {
      result.machine = "prefetch";
    }
  }
  return result;
}

/**
 * Machine events get their own provider_event_id so a prefetch/scanner hit
 * never claims the dedupe slot of the real person's open or click.
 * Apple MPP opens are counted like Klaviyo does, so they keep the main slot.
 */
export function engagementEventIdSuffix(machine?: EngagementMachine): string {
  return machine && machine !== "apple_mpp" ? ":machine" : "";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Shown instead of a silent redirect when a link cannot be verified. */
export function leavingPage(target: string): string {
  const safe = escapeHtml(target);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Continue to link</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f5f2;color:#1c1c1c;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif}main{max-width:440px;padding:40px 28px;text-align:center}p{margin:0 0 20px;color:#555}code{display:block;word-break:break-all;margin:0 0 28px;padding:12px;background:#fff;border:1px solid #e5e2dc;font-size:13px}a{display:inline-block;padding:12px 28px;background:#1c1c1c;color:#fff;text-decoration:none;letter-spacing:.04em}</style></head><body><main><p>This link will take you to:</p><code>${safe}</code><a href="${safe}" rel="noopener noreferrer">Continue</a></main></body></html>`;
}
