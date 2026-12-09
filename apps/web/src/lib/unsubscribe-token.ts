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
  // Legacy tokens carry no store. Resolve only when exactly one store has a
  // live profile for this email; otherwise the store is ambiguous and the
  // token stays unresolved (hard store isolation, no default store).
  const subscribers = await service.listEmailSubscribers({
    email: legacyClaims.email,
  });
  const storeIds = [
    ...new Set(
      subscribers
        .map((row) => row.store_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  if (storeIds.length === 1) {
    return { email: legacyClaims.email, storeId: storeIds[0] };
  }
  return { email: legacyClaims.email };
}

/** @deprecated Prefer resolveUnsubscribeTarget for store-scoped unsub. */
export async function resolveUnsubscribeEmail(token: string) {
  return (await resolveUnsubscribeTarget(token))?.email ?? null;
}
