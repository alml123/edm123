import { NextResponse, type NextRequest } from "next/server";

import { normalizeEmail } from "@ermes/core/validation";
import {
  getCredential,
  getMessagingService,
  listResendWebhookSecrets,
} from "@ermes/db";

import { boundedBody } from "@/lib/bounded-body";
import {
  hasFreshSvixHeaders,
  verifyWebhookSignature,
} from "@/lib/resend-svix";

export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 1_000_000;

type ResendWebhookPayload = {
  type:
    | "email.sent"
    | "email.delivered"
    | "email.opened"
    | "email.clicked"
    | "email.bounced"
    | "email.complained";
  created_at: string;
  data: {
    email_id: string;
    from: string;
    to: string[];
    subject?: string;
    created_at: string;
    click?: {
      link: string;
      timestamp: string;
    };
    bounce?: {
      message?: string;
      type?: string;
      subType?: string;
    };
  };
};

const resendEventMap: Record<
  string,
  "sent" | "delivered" | "opened" | "clicked" | "bounced" | "complained"
> = {
  "email.bounced": "bounced",
  "email.clicked": "clicked",
  "email.complained": "complained",
  "email.delivered": "delivered",
  "email.opened": "opened",
  "email.sent": "sent",
};

export async function POST(request: NextRequest) {
  let rawBody: string;
  try {
    rawBody = (await boundedBody(request, MAX_WEBHOOK_BYTES)).toString("utf8");
  } catch {
    return NextResponse.json({ message: "Request too large" }, { status: 413 });
  }

  const headers = {
    svixId: request.headers.get("svix-id") ?? undefined,
    svixSignature: request.headers.get("svix-signature") ?? undefined,
    svixTimestamp: request.headers.get("svix-timestamp") ?? undefined,
  };
  const isProduction = process.env.NODE_ENV === "production";

  // Reject missing/stale Svix headers before any credential DB reads.
  if (!hasFreshSvixHeaders(headers)) {
    if (!headers.svixId || !headers.svixSignature || !headers.svixTimestamp) {
      return NextResponse.json(
        { message: "Missing webhook signature headers" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { message: "Invalid webhook signature" },
      { status: 401 },
    );
  }

  const secrets = [
    ...new Set(
      [
        await getCredential("resendWebhookSecret"),
        process.env.RESEND_WEBHOOK_SECRET,
        ...(await listResendWebhookSecrets()),
      ].filter((value): value is string => Boolean(value)),
    ),
  ];

  const accepted =
    secrets.length === 0
      ? verifyWebhookSignature(rawBody, headers, undefined, isProduction)
      : secrets.some((secret) =>
          verifyWebhookSignature(rawBody, headers, secret, isProduction),
        );

  if (!accepted) {
    return NextResponse.json(
      { message: "Invalid webhook signature" },
      { status: 401 },
    );
  }

  let payload: ResendWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as ResendWebhookPayload;
  } catch {
    return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 });
  }

  if (
    !payload.data ||
    !Array.isArray(payload.data.to) ||
    typeof payload.data.email_id !== "string"
  ) {
    return NextResponse.json(
      { message: "Invalid webhook payload" },
      { status: 400 },
    );
  }

  const eventType = resendEventMap[payload.type];
  if (!eventType) {
    return NextResponse.json({ ignored: true, received: true });
  }

  if (payload.type === "email.sent") {
    return NextResponse.json({
      reason: "Already logged on send",
      received: true,
      skipped: true,
    });
  }

  const subscriberEmail = payload.data.to[0]
    ? normalizeEmail(payload.data.to[0])
    : "";
  if (!subscriberEmail) {
    return NextResponse.json(
      { message: "No recipient email" },
      { status: 400 },
    );
  }

  const providerEventId = request.headers.get("svix-id");
  if (!providerEventId) {
    return NextResponse.json(
      { message: "Missing svix-id" },
      { status: 400 },
    );
  }

  const service = getMessagingService();
  const attribution = await service.resolveEmailSendAttribution({
    messageId: payload.data.email_id,
  });
  const metadata: Record<string, unknown> = {
    from: payload.data.from,
    provider: "resend",
    resend_created_at: payload.data.created_at,
    subject: payload.data.subject,
  };

  if (payload.type === "email.clicked" && payload.data.click) {
    metadata.click_timestamp = payload.data.click.timestamp;
    metadata.click_url = payload.data.click.link;
  }

  if (payload.type === "email.bounced" && payload.data.bounce) {
    metadata.bounce_message = payload.data.bounce.message;
    if (payload.data.bounce.type) {
      metadata.bounce_type = payload.data.bounce.type;
    }
    if (payload.data.bounce.subType) {
      metadata.bounce_sub_type = payload.data.bounce.subType;
    }
  }

  let storeIds: string[] = [];
  if (payload.type === "email.bounced" || payload.type === "email.complained") {
    const resolved = await resolveStoreIdForResendEvent(service, {
      campaignId: attribution?.campaign_id ?? null,
      flowRunId: attribution?.flow_run_id ?? null,
      from: payload.data.from,
      subscriberEmail,
    });
    if (resolved) {
      storeIds = [resolved];
    } else {
      // Fan-out: suppress every store that holds this address. Better than a
      // silent 200 (mail keeps sending) or endless 5xx when resolution is
      // permanently ambiguous across multi-store tenants.
      storeIds = await listStoreIdsForSubscriberEmail(service, subscriberEmail);
      if (storeIds.length === 0) {
        console.error(
          JSON.stringify({
            alert: "resend_webhook_store_unresolved",
            email: subscriberEmail,
            event_type: eventType,
            provider_event_id: providerEventId,
          }),
        );
        return NextResponse.json(
          {
            message: "store_id unresolved; retry later",
            event_type: eventType,
          },
          { status: 503 },
        );
      }
    }
  }

  const result = await service.applyResendDeliverabilityEvent({
    campaign_id: attribution?.campaign_id ?? null,
    event_type: eventType as
      | "delivered"
      | "opened"
      | "clicked"
      | "bounced"
      | "complained",
    flow_run_id: attribution?.flow_run_id ?? null,
    flow_step_key: attribution?.flow_step_key ?? null,
    message_id: payload.data.email_id,
    metadata,
    provider_event_id: providerEventId,
    store_ids: storeIds,
    subscriber_email: subscriberEmail,
    template_id: attribution?.template_id ?? null,
    template_version_id: attribution?.template_version_id ?? null,
  });

  if (result.duplicate) {
    return NextResponse.json({
      duplicate: true,
      event_logged: eventType,
      received: true,
    });
  }

  return NextResponse.json({
    event_logged: eventType,
    received: true,
    suppressed_stores: storeIds.length || undefined,
  });
}

export function GET() {
  return NextResponse.json({
    message: "Resend webhook endpoint active",
    status: "ok",
  });
}

async function listStoreIdsForSubscriberEmail(
  service: ReturnType<typeof getMessagingService>,
  subscriberEmail: string,
): Promise<string[]> {
  const subscribers = await service.listEmailSubscribers({
    email: subscriberEmail,
  });
  return [
    ...new Set(
      subscribers
        .map((row) =>
          typeof row.store_id === "string" ? row.store_id : undefined,
        )
        .filter((value): value is string => Boolean(value)),
    ),
  ];
}

async function resolveStoreIdForResendEvent(
  service: ReturnType<typeof getMessagingService>,
  input: {
    campaignId: string | null;
    flowRunId: string | null;
    from: string;
    subscriberEmail: string;
  },
) {
  if (input.campaignId) {
    const campaign = await service
      .retrieveEmailCampaign(input.campaignId)
      .catch(() => null);
    if (typeof campaign?.store_id === "string") return campaign.store_id;
  }
  if (input.flowRunId) {
    const run = await service
      .retrieveEmailFlowRun(input.flowRunId)
      .catch(() => null);
    if (typeof run?.flow_id === "string") {
      const flow = await service
        .retrieveEmailFlow(String(run.flow_id))
        .catch(() => null);
      if (typeof flow?.store_id === "string") return flow.store_id;
    }
  }
  const fromEmail = input.from.match(/<([^>]+)>/)?.[1] ?? input.from;
  const stores = await import("@ermes/db").then(({ listStores }) =>
    listStores(),
  );
  const matched = stores.filter(
    (store) =>
      store.merchant?.senderEmail &&
      store.merchant.senderEmail.toLowerCase() === fromEmail.toLowerCase(),
  );
  if (matched.length === 1) return matched[0].id;
  const subscribers = await service.listEmailSubscribers({
    email: input.subscriberEmail,
  });
  if (subscribers.length === 1 && typeof subscribers[0].store_id === "string") {
    return subscribers[0].store_id;
  }
  return undefined;
}
