import { createHmac, timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { normalizeEmail } from "@ermes/core/validation";
import {
  getCredential,
  getMessagingService,
  listResendWebhookSecrets,
} from "@ermes/db";

export const dynamic = "force-dynamic";

type ResendWebhookPayload = {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string | string[];
    subject?: string;
    created_at?: string;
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
  try {
    return await handleResendWebhook(request);
  } catch (error) {
    console.error("[resend.webhook] unhandled error", error);
    // Stable 503 (not opaque 500) so Resend retries instead of treating the
    // endpoint as permanently broken during brief outages.
    return NextResponse.json(
      { message: "Webhook temporarily unavailable" },
      { status: 503 },
    );
  }
}

async function handleResendWebhook(request: NextRequest) {
  const rawBody = await request.text();
  const headers = {
    svixId: request.headers.get("svix-id") ?? undefined,
    svixSignature: request.headers.get("svix-signature") ?? undefined,
    svixTimestamp: request.headers.get("svix-timestamp") ?? undefined,
  };
  const isProduction = process.env.NODE_ENV === "production";
  const secrets = await loadWebhookSecrets();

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
    // Valid signature but unusable body — acknowledge so Resend does not
    // accumulate endpoint failures from malformed retries.
    return NextResponse.json({
      ignored: true,
      received: true,
      reason: "invalid_json",
    });
  }

  const recipients = normalizeRecipients(payload.data?.to);
  const emailId =
    typeof payload.data?.email_id === "string" ? payload.data.email_id : "";
  if (!payload.data || !emailId || recipients.length === 0) {
    return NextResponse.json({
      ignored: true,
      received: true,
      reason: "invalid_payload",
    });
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

  const subscriberEmail = normalizeEmail(recipients[0] ?? "");
  if (!subscriberEmail) {
    return NextResponse.json({
      ignored: true,
      received: true,
      reason: "no_recipient",
    });
  }

  try {
    const service = getMessagingService();
    const attribution = await service.resolveEmailSendAttribution({
      messageId: emailId,
    });
    const providerEventId = request.headers.get("svix-id")?.trim() || null;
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

    const isIssue =
      payload.type === "email.bounced" || payload.type === "email.complained";
    // Hard store isolation: suppress only in the store that sent the message.
    // When that store cannot be determined, nothing is suppressed anywhere;
    // the event is still logged and the gap is reported.
    const storeId = isIssue
      ? await resolveStoreIdForResendEvent(service, {
          campaignId: attribution?.campaign_id ?? null,
          flowRunId: attribution?.flow_run_id ?? null,
          from: payload.data.from ?? "",
          subscriberEmail,
        })
      : undefined;
    if (isIssue && !storeId) {
      console.warn("[store-isolation] bounce/complaint without store", {
        emailId,
        eventType,
      });
    }

    const eventInput = {
      campaign_id: attribution?.campaign_id ?? null,
      event_type: eventType,
      flow_run_id: attribution?.flow_run_id ?? null,
      flow_step_key: attribution?.flow_step_key ?? null,
      message_id: emailId,
      metadata,
      subscriber_email: subscriberEmail,
      template_id: attribution?.template_id ?? null,
      template_version_id: attribution?.template_version_id ?? null,
    } as const;

    if (providerEventId) {
      // Event row, suppression and profile update commit together, and only
      // for the first delivery of this svix-id: Resend retries and concurrent
      // duplicates can never count a bounce twice.
      const applied = await service.applyResendDeliverabilityEvent({
        ...eventInput,
        provider_event_id: providerEventId,
        store_id: storeId ?? null,
      });
      return NextResponse.json({
        ...(applied.duplicate ? { duplicate: true } : {}),
        event_logged: eventType,
        received: true,
        ...(isIssue && !storeId
          ? { suppression_skipped: "store_id unresolved" }
          : {}),
      });
    }

    // No svix-id (local/dev only; production requires a signed request).
    if (isIssue && storeId) {
      await service.recordSuppression(
        subscriberEmail,
        payload.type === "email.bounced" ? "bounce" : "complaint",
        "resend",
        storeId,
      );
    }
    await service.logEmailEvent(eventInput);
    return NextResponse.json({
      event_logged: eventType,
      received: true,
      ...(isIssue && !storeId
        ? { suppression_skipped: "store_id unresolved" }
        : {}),
    });
  } catch (error) {
    console.error("[resend.webhook] processing failed", error);
    return NextResponse.json(
      { message: "Webhook processing failed" },
      { status: 503 },
    );
  }
}

export function GET() {
  return NextResponse.json({
    message: "Resend webhook endpoint active",
    status: "ok",
  });
}

export function HEAD() {
  return new NextResponse(null, { status: 200 });
}

async function loadWebhookSecrets(): Promise<string[]> {
  const secrets: string[] = [];
  // Env first so signature verification still works if Postgres is briefly down.
  if (process.env.RESEND_WEBHOOK_SECRET) {
    secrets.push(process.env.RESEND_WEBHOOK_SECRET);
  }
  try {
    const installationSecret = await getCredential("resendWebhookSecret");
    if (installationSecret) secrets.push(installationSecret);
  } catch (error) {
    console.warn("[resend.webhook] installation secret unavailable", error);
  }
  try {
    secrets.push(...(await listResendWebhookSecrets()));
  } catch (error) {
    console.warn("[resend.webhook] store secrets unavailable", error);
  }
  return [...new Set(secrets.filter(Boolean))];
}

function normalizeRecipients(to: string | string[] | undefined): string[] {
  if (!to) return [];
  if (Array.isArray(to)) {
    return to.filter((value): value is string => typeof value === "string");
  }
  if (typeof to === "string") return [to];
  return [];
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

function verifyWebhookSignature(
  payload: string,
  headers: {
    svixId?: string;
    svixTimestamp?: string;
    svixSignature?: string;
  },
  secret: string | undefined,
  isProduction: boolean,
): boolean {
  if (!secret) {
    return !isProduction;
  }

  const { svixId, svixSignature, svixTimestamp } = headers;
  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }

  const timestamp = Number.parseInt(svixTimestamp, 10);
  if (
    !Number.isFinite(timestamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300
  ) {
    return false;
  }

  try {
    const secretBytes = Buffer.from(
      secret.startsWith("whsec_") ? secret.slice(6) : secret,
      "base64",
    );
    const expectedSignature = createHmac("sha256", secretBytes)
      .update(`${svixId}.${svixTimestamp}.${payload}`)
      .digest("base64");

    for (const signatureEntry of svixSignature.split(" ")) {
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
