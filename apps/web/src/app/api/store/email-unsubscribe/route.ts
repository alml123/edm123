import { NextResponse, type NextRequest } from "next/server";

import { getMessagingService } from "@ermes/db";

import { handleRouteError, parseBody, redirectOrJson } from "@/lib/http";
import { enforcePublicRateLimit } from "@/lib/public-security";
import { resolveUnsubscribeTarget } from "@/lib/unsubscribe-token";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token") ?? "";
    return NextResponse.json({
      valid: Boolean(await resolveUnsubscribeTarget(token)),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request);
    const queryToken = request.nextUrl.searchParams.get("token");
    const token =
      queryToken ?? (typeof body.token === "string" ? body.token : "");
    const target = await resolveUnsubscribeTarget(token);

    if (!target?.email || !target.storeId) {
      // Invalid / unresolved token: rate-limit by IP to blunt enumeration.
      const rateLimited = await enforcePublicRateLimit(
        request,
        "token-mutation",
      );
      if (rateLimited) return rateLimited;
      const payload = { status: "link-invalid", success: true };
      return queryToken
        ? NextResponse.json(payload)
        : await redirectOrJson(request, payload, "/unsubscribe");
    }

    // A valid token is a high-entropy credential and unsubscribe is
    // idempotent: no IP rate limit, so mailbox one-click POSTs (many users
    // behind the same Gmail/Apple proxy IPs) can never get a 429.
    await getMessagingService().unsubscribe(target.email, target.storeId);

    const payload = {
      status: "unsubscribed",
      success: true,
    };
    // The confirmation page keeps the token so it can show which store the
    // reader just left; the token stays valid for a repeat (idempotent) POST.
    return queryToken
      ? NextResponse.json(payload)
      : await redirectOrJson(request, { ...payload, token }, "/unsubscribe");
  } catch (error) {
    return handleRouteError(error);
  }
}
