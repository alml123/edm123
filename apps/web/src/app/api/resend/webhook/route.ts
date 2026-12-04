import { NextResponse, type NextRequest } from "next/server";

import { normalizeEmail } from "@ermes/core/validation";
import {
  getCredential,
  getMessagingService,
  listResendWebhookSecrets,
} from "@ermes/db";

import { verifyWebhookSignature } from "@/lib/resend-svix";

export const dynamic = "force-dynamic";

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
      message: string;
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
  const rawBody = await request.text();
  const headers = {
    svixId: request.headers.get("svix-id") ?? undefined,
    svixSignature: request.headers.get("svix-signature") ?? undefined,
    svixTimestamp: request.headers.get("svix-timestamp") ?? undefined,
  };
  const isProduction = process.env.NODE_ENV === "production";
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

  if (eventType === "sent") {
    return NextResponse.json({
      reason: "Already logged on send",
      received: true,
      skipped: true,
    });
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
  }

  let storeId: string | undefined;
  if (payload.type === "email.bounced" || payload.type === "email.complained") {
    storeId = await resolveStoreIdForResendEvent(service, {
      campaignId: attribution?.campaign_id ?? null,
      flowRunId: attribution?.flow_run_id ?? null,
      from: payload.data.from,
      subscriberEmail,
    });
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
    store_id: storeId ?? null,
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

  if (
    (payload.type === "email.bounced" || payload.type === "email.complained") &&
    !storeId
  ) {
    return NextResponse.json({
      event_logged: eventType,
      received: true,
      suppression_skipped: "store_id unresolved",
    });
  }

  return NextResponse.json({ event_logged: eventType, received: true });
}

export function GET() {
  return NextResponse.json({
    message: "Resend webhook endpoint active",
    status: "ok",
  });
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
