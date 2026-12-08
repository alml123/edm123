import { NextResponse, type NextRequest } from "next/server";

import { verifyPreferenceToken } from "@ermes/core";
import { getMessagingService } from "@ermes/db";

import { handleRouteError, parseBody, redirectOrJson } from "@/lib/http";
import { enforcePublicRateLimit } from "@/lib/public-security";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const target = await resolvePreferenceTarget(
    request.nextUrl.searchParams.get("token") ?? "",
  );
  if (!target) {
    return NextResponse.json({ valid: false });
  }

  const subscribers = await getMessagingService().listEmailSubscribers({
    email: target.email,
    store_id: target.storeId,
  });
  const subscriber = subscribers[0] ?? null;

  return NextResponse.json({
    marketing_email: subscriber ? subscriber.subscribed !== false : false,
    store_id: target.storeId,
    valid: true,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request);
    const token = typeof body.token === "string" ? body.token : "";
    const target = await resolvePreferenceTarget(token);
    const marketingEmail =
      body.marketing_email === "true" ||
      body.marketing_email === true ||
      body.marketing_email === "on";

    if (!target?.storeId) {
      return await redirectOrJson(
        request,
        { status: "link-invalid", success: true },
        "/preferences",
      );
    }

    const rateLimited = await enforcePublicRateLimit(request, "token-mutation");
    if (rateLimited) return rateLimited;
    const service = getMessagingService();
    if (marketingEmail) {
      await service.subscribe(target.email, {
        source: "preferences",
        store_id: target.storeId,
      });
    } else {
      await service.unsubscribe(target.email, target.storeId);
    }

    return await redirectOrJson(
      request,
      // Keep the token so the page can show the saved state for this store.
      {
        status: "saved",
        success: true,
        token,
      },
      "/preferences",
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

async function resolvePreferenceTarget(token: string): Promise<{
  email: string;
  storeId: string;
} | null> {
  if (!token) return null;
  const service = getMessagingService();
  const opaque = await service.resolveEmailPreferenceLink(token, "preferences");
  if (opaque?.email && opaque.storeId) {
    return { email: opaque.email, storeId: opaque.storeId };
  }

  // Legacy JWT tokens have no store claim — refuse rather than mutate the wrong shop.
  const legacy = verifyPreferenceToken({
    previousSecret: process.env.PREFERENCE_TOKEN_PREVIOUS_SECRET,
    purpose: "preferences",
    secret: process.env.PREFERENCE_TOKEN_SECRET ?? "",
    token,
  });
  if (!legacy?.email) return null;
  return null;
}
