import { createHmac, timingSafeEqual } from "node:crypto";

export type SvixWebhookHeaders = {
  svixId?: string;
  svixTimestamp?: string;
  svixSignature?: string;
};

/** Cheap header/timestamp gate before any secret DB lookup. */
export function hasFreshSvixHeaders(
  headers: SvixWebhookHeaders,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { svixId, svixSignature, svixTimestamp } = headers;
  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }
  const timestamp = Number.parseInt(svixTimestamp, 10);
  return (
    Number.isFinite(timestamp) && Math.abs(nowSeconds - timestamp) <= 300
  );
}

/** Verifies Resend/Svix signatures over the raw request body string. */
export function verifyWebhookSignature(
  payload: string,
  headers: SvixWebhookHeaders,
  secret: string | undefined,
  isProduction: boolean,
): boolean {
  if (!secret) {
    return !isProduction;
  }

  if (!hasFreshSvixHeaders(headers)) {
    return false;
  }

  const { svixId, svixSignature, svixTimestamp } = headers;

  try {
    const secretBytes = Buffer.from(
      secret.startsWith("whsec_") ? secret.slice(6) : secret,
      "base64",
    );
    const expectedSignature = createHmac("sha256", secretBytes)
      .update(`${svixId}.${svixTimestamp}.${payload}`)
      .digest("base64");

    for (const signatureEntry of (svixSignature ?? "").split(" ")) {
      const [version, signature] = signatureEntry.split(",");
      if (version !== "v1" || !signature) {
        continue;
      }

      const expected = Buffer.from(expectedSignature);
      const actual = Buffer.from(signature);
      if (
        expected.length === actual.length &&
        timingSafeEqual(actual, expected)
      ) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}
