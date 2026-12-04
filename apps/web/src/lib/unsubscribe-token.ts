import { verifyPreferenceToken } from "@ermes/core";
import { getMessagingService } from "@ermes/db";

export async function resolveUnsubscribeTarget(token: string): Promise<{
  email: string;
  storeId?: string;
} | null> {
  if (!token) return null;

  const service = getMessagingService();
  const opaqueLink = await service.resolveEmailPreferenceLink(
    token,
    "unsubscribe",
  );
  if (opaqueLink) {
    return {
      email: opaqueLink.email,
      storeId:
        typeof opaqueLink.storeId === "string" ? opaqueLink.storeId : undefined,
    };
  }

  const legacyClaims = verifyPreferenceToken({
    previousSecret: process.env.PREFERENCE_TOKEN_PREVIOUS_SECRET,
    purpose: "unsubscribe",
    secret: process.env.PREFERENCE_TOKEN_SECRET ?? "",
    token,
  });
  if (!legacyClaims?.email) return null;
  return { email: legacyClaims.email };
}

/** @deprecated Prefer resolveUnsubscribeTarget for store-scoped unsub. */
export async function resolveUnsubscribeEmail(token: string) {
  return (await resolveUnsubscribeTarget(token))?.email ?? null;
}
