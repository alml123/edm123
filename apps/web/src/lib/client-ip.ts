/**
 * Railway (and similar reverse proxies) append the connecting peer to
 * X-Forwarded-For. Trust only that rightmost hop — ignore spoofable
 * client-supplied identity headers from the request originator.
 */
export function resolveClientIpFromForwardedFor(
  forwardedFor: string | null | undefined,
): string {
  const parts = (forwardedFor ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.at(-1) || "unknown";
}
