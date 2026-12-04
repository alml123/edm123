import { createHash } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { verifyClickRedirect } from "@ermes/core";
import { getMessagingService } from "@ermes/db";

export const dynamic = "force-dynamic";

function safeRedirectTarget(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get("k")?.trim() || "";
  const signature = request.nextUrl.searchParams.get("s")?.trim() || "";
  const rawDestination = request.nextUrl.searchParams.get("u");
  const target = safeRedirectTarget(rawDestination);
  if (!target || !rawDestination) {
    return NextResponse.json({ message: "Invalid destination" }, { status: 400 });
  }

  const secret = process.env.PREFERENCE_TOKEN_SECRET ?? "";
  // Verify against the same decoded `u` string that was signed at inject time.
  if (!key || !verifyClickRedirect(secret, key, rawDestination, signature)) {
    return NextResponse.json(
      { message: "Invalid click signature" },
      { status: 400 },
    );
  }

  try {
    const service = getMessagingService();
    const attribution = await service.resolveEmailSendAttribution({
      idempotencyKey: key,
    });
    if (attribution?.subscriber_email) {
      const urlHash = createHash("sha256")
        .update(target)
        .digest("hex")
        .slice(0, 16);
      await service.logEmailEvent({
        campaign_id: attribution.campaign_id,
        event_type: "clicked",
        flow_run_id: attribution.flow_run_id,
        flow_step_key: attribution.flow_step_key,
        message_id: attribution.message_id,
        metadata: {
          click_url: target,
          provider: "ermes",
          source: "click_redirect",
        },
        provider_event_id: `ermes-click:${key}:${urlHash}`,
        subscriber_email: attribution.subscriber_email,
        template_id: attribution.template_id,
        template_version_id: attribution.template_version_id,
      });
    }
  } catch {
    // Still redirect even if logging fails.
  }

  return NextResponse.redirect(target, { status: 302 });
}
