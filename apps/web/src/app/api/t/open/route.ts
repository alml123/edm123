import { NextResponse, type NextRequest } from "next/server";

import { getMessagingService } from "@ermes/db";

import {
  classifyEngagementClient,
  engagementEventIdSuffix,
} from "@/lib/click-tracking";

export const dynamic = "force-dynamic";

const PIXEL_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64",
);

export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get("k")?.trim() || "";
  if (key) {
    try {
      const service = getMessagingService();
      const attribution = await service.resolveEmailSendAttribution({
        idempotencyKey: key,
      });
      if (attribution?.subscriber_email) {
        const client = classifyEngagementClient(request, attribution.sent_at);
        await service.logEmailEvent({
          campaign_id: attribution.campaign_id,
          event_type: "opened",
          flow_run_id: attribution.flow_run_id,
          flow_step_key: attribution.flow_step_key,
          message_id: attribution.message_id,
          metadata: {
            ...client,
            provider: "ermes",
            source: "open_pixel",
          },
          provider_event_id: `ermes-open:${key}${engagementEventIdSuffix(client.machine)}`,
          subscriber_email: attribution.subscriber_email,
          template_id: attribution.template_id,
          template_version_id: attribution.template_version_id,
        });
      }
    } catch {
      // Tracking must never break email clients.
    }
  }

  return new NextResponse(PIXEL_GIF, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "Content-Type": "image/gif",
      "Content-Length": String(PIXEL_GIF.length),
    },
  });
}
