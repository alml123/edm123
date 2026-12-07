import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Server-only (node:crypto): kept out of the package index so browser bundles
 * never pull it in. Import from "@ermes/core/click-signature".
 *
 * HMAC over `trackingKey + "\n" + destinationUrl` (base64url) so the click
 * redirect cannot be used as an open redirect on the sending domain.
 */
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
  const expected = Buffer.from(
    signClickRedirect(secret, trackingKey, destinationUrl),
  );
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
