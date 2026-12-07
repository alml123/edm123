import { createHash } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { verifyClickRedirect } from "@ermes/core/click-signature";
import { getMessagingService } from "@ermes/db";

import {
  classifyEngagementClient,
  isTrustedHost,
  leavingPage,
  trustedRedirectHosts,
} from "@/lib/click-tracking";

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

function clickSigningSecret() {
  const secret = process.env.PREFERENCE_TOKEN_SECRET ?? "";
  return secret ? `${secret}:click-redirect` : "";
}

export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get("k")?.trim() || "";
  const signature = request.nextUrl.searchParams.get("s")?.trim() || "";
  const rawDestination = request.nextUrl.searchParams.get("u");
  const target = safeRedirectTarget(rawDestination);
  if (!target || !rawDestination) {
    return NextResponse.json(
      { message: "Invalid destination" },
      { status: 400 },
    );
  }

  const signed = verifyClickRedirect(
    clickSigningSecret(),
    key,
    rawDestination,
    signature,
  );

  if (key) {
    try {
      const service = getMessagingService();
      const attribution = await service.resolveEmailSendAttribution({
        idempotencyKey: key,
      });
      if (attribution?.subscriber_email) {
        const client = classifyEngagementClient(request);
        const urlHash = createHash("sha256")
          .update(target)
          .digest("hex")
          .slice(0, 16);
        const shared = {
          campaign_id: attribution.campaign_id,
          flow_run_id: attribution.flow_run_id,
          flow_step_key: attribution.flow_step_key,
          message_id: attribution.message_id,
          subscriber_email: attribution.subscriber_email,
          template_id: attribution.template_id,
          template_version_id: attribution.template_version_id,
        };
        await service.logEmailEvent({
          ...shared,
          event_type: "clicked",
          metadata: {
            ...client,
            click_url: target,
            provider: "ermes",
            signed,
            source: "click_redirect",
          },
          provider_event_id: `ermes-click:${key}:${urlHash}`,
        });
        // A click proves the email was opened even when images were blocked.
        await service.logEmailEvent({
          ...shared,
          event_type: "opened",
          metadata: {
            ...client,
            provider: "ermes",
            source: "click_implied_open",
          },
          provider_event_id: `ermes-open:${key}`,
        });
      }
    } catch {
      // Tracking must never block the customer from reaching the link.
    }
  }

  if (
    signed ||
    isTrustedHost(target, await trustedRedirectHosts().catch(() => []))
  ) {
    return NextResponse.redirect(target, { status: 302 });
  }
  // Unsigned link to a non-brand host (old email or a forged URL): show the
  // destination instead of silently redirecting, so the sending domain cannot
  // be abused as an open redirect.
  return new NextResponse(leavingPage(target), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
    status: 200,
  });
}
