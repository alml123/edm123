import {
  assertSendAllowed,
  recordStoreSend,
  storeLinkBaseUrl,
  type MessagingService,
} from "@ermes/db";
import { Resend } from "resend";

import { signClickRedirect } from "@ermes/core/click-signature";

import {
  type FlowStepEmail,
  type MessageKind,
  injectEmailEngagementTracking,
  renderHandlebarsTemplate,
} from "@ermes/core";

interface SendRenderedEmailInput {
  campaignId?: string;
  campaignRecipientId?: string;
  campaignRevisionId?: string;
  context: Record<string, unknown>;
  flowRunId?: string | null;
  flowStepKey?: string;
  flowVersionId?: string;
  messageKind: MessageKind;
  metadata?: Record<string, unknown>;
  subject: string;
  storeId?: string | null;
  subscriberEmail: string;
  smartSendingHours?: number;
  template: Record<string, unknown>;
  templateVersionId?: string;
  flowId?: string | null;
  html: string;
  idempotencyKey: string;
  oneClickUnsubscribeUrl?: string;
  text?: string;
  unsubscribeUrl?: string;
}

/**
 * A send the provider did not accept. `retryable` covers rate limits (429),
 * provider outages (5xx) and network errors or timeouts (no status); the
 * job can retry with the same idempotency key and Resend sends at most once.
 */
export class ProviderSendError extends Error {
  readonly retryable: boolean;
  readonly statusCode: number | null;

  constructor(message: string, statusCode: number | null) {
    super(message);
    this.name = "ProviderSendError";
    this.statusCode = statusCode;
    this.retryable =
      statusCode === null || statusCode === 429 || statusCode >= 500;
  }
}

/** Same derivation as the web click route; both read PREFERENCE_TOKEN_SECRET. */
function clickSigningSecret() {
  const secret = process.env.PREFERENCE_TOKEN_SECRET ?? "";
  return secret ? `${secret}:click-redirect` : "";
}

async function resolveStoreIdForSend(
  service: MessagingService,
  input: SendRenderedEmailInput,
) {
  if (typeof input.storeId === "string" && input.storeId) return input.storeId;
  if (input.campaignId) {
    const campaign = await service.retrieveEmailCampaign(input.campaignId);
    if (typeof campaign.store_id === "string") return campaign.store_id;
  }
  if (input.flowId) {
    const flow = await service.retrieveEmailFlow(input.flowId);
    if (typeof flow.store_id === "string") return flow.store_id;
  }
  throw new Error("store_id is required before sending email (hard isolation)");
}

export async function sendRenderedEmail(
  service: MessagingService,
  input: SendRenderedEmailInput,
) {
  const storeId = await resolveStoreIdForSend(service, input);
  const deliveryAccount = await service.resolveDeliveryAccount(storeId);
  // Safety net: emergency pause and the per-store 24h marketing cap. Both
  // throw a deferrable error before anything is claimed, so the job is held
  // and retried later instead of being sent or failed.
  await assertSendAllowed(storeId, input.messageKind);
  const runtime = await service.getRuntimeSettings();
  const senderName = deliveryAccount.senderName || runtime.emailSenderName;
  const senderEmail = deliveryAccount.senderEmail || runtime.emailFrom;
  const from = `${senderName} <${senderEmail}>`;
  const apiKey = deliveryAccount.apiKey;
  const eventId = input.idempotencyKey;
  const claimed = await service.claimDelivery({
    campaignId: input.campaignId,
    campaignRecipientId: input.campaignRecipientId,
    campaignRevisionId: input.campaignRevisionId,
    flowId: input.flowId ?? undefined,
    flowRunId: input.flowRunId ?? undefined,
    flowVersionId: input.flowVersionId,
    idempotencyKey: input.idempotencyKey,
    messageKind: input.messageKind,
    recipientEmail: input.subscriberEmail,
    templateId: String(input.template.id),
    templateVersionId: input.templateVersionId,
  });

  if (claimed.claim === "complete") {
    return {
      alreadyComplete: true,
      dryRun: claimed.delivery.state === "dry_run",
      messageId:
        typeof claimed.delivery.provider_id === "string"
          ? claimed.delivery.provider_id
          : undefined,
      skipReason:
        typeof claimed.delivery.last_error === "string"
          ? claimed.delivery.last_error
          : undefined,
      skipped: claimed.delivery.state === "skipped",
    };
  }
  if (claimed.claim === "busy") {
    throw new Error(
      `Delivery ${input.idempotencyKey} is already being processed`,
    );
  }

  // Re-check suppression right before the provider call: a campaign can sit in
  // the queue for minutes, and an unsubscribe or bounce webhook may land after
  // the processor's earlier gate. Checked in the sending store only.
  const suppression = await service.getSuppressionState(
    input.subscriberEmail,
    input.messageKind,
    storeId,
  );
  if (!suppression.allowed) {
    await service.logEmailEvent({
      campaign_id: input.campaignId ?? null,
      event_type: "skipped",
      flow_run_id: input.flowRunId ?? null,
      flow_step_key: input.flowStepKey ?? null,
      metadata: {
        ...input.metadata,
        flow_id: input.flowId ?? undefined,
        message_kind: input.messageKind,
        skip_category: "suppression",
        skip_reason: suppression.reason,
        store_id: storeId,
      },
      provider_event_id: `skip:${input.idempotencyKey}:suppression`,
      subscriber_email: input.subscriberEmail,
      template_id: String(input.template.id),
      template_version_id: input.templateVersionId ?? null,
    });
    await service.completeDelivery(input.idempotencyKey, {
      state: "skipped",
    });
    return {
      dryRun: false,
      messageId: undefined,
      skipReason: suppression.reason,
      skipped: true,
    };
  }

  if (input.messageKind === "marketing") {
    const source = input.flowId
      ? `flow:${input.flowId}`
      : input.campaignId
        ? `campaign:${input.campaignId}`
        : "marketing-email";
    if (input.smartSendingHours) {
      const contact = await service.claimMarketingSendWindow({
        deliveryKey: input.idempotencyKey,
        email: input.subscriberEmail,
        hours: input.smartSendingHours,
        source,
        storeId,
      });
      if (!contact.allowed) {
        await service.logEmailEvent({
          campaign_id: input.campaignId ?? null,
          event_type: "skipped",
          flow_run_id: input.flowRunId ?? null,
          flow_step_key: input.flowStepKey ?? null,
          metadata: {
            ...input.metadata,
            flow_id: input.flowId ?? undefined,
            message_kind: input.messageKind,
            skip_category: "smart_sending",
            skip_reason: contact.reason,
            smart_sending_hours: input.smartSendingHours,
            store_id: storeId ?? undefined,
          },
          provider_event_id: `skip:${input.idempotencyKey}:smart-sending`,
          subscriber_email: input.subscriberEmail,
          template_id: String(input.template.id),
          template_version_id: input.templateVersionId ?? null,
        });
        await service.completeDelivery(input.idempotencyKey, {
          state: "skipped",
        });
        return {
          dryRun: false,
          messageId: undefined,
          skipReason: contact.reason,
          skipped: true,
        };
      }
    } else {
      await service.recordMarketingSendAttempt({
        deliveryKey: input.idempotencyKey,
        email: input.subscriberEmail,
        source,
        storeId,
      });
    }
  }

  const appUrl = await storeLinkBaseUrl(storeId);
  const trackedHtml =
    appUrl && input.html
      ? injectEmailEngagementTracking(input.html, {
          clickBaseUrl: `${appUrl}/api/t/click`,
          openUrl: `${appUrl}/api/t/open`,
          signClickUrl: clickSigningSecret()
            ? (key, url) => signClickRedirect(clickSigningSecret(), key, url)
            : undefined,
          trackingKey: input.idempotencyKey,
        })
      : input.html;

  let result;
  try {
    result = await new Resend(apiKey).emails.send(
      {
        from,
        headers: input.oneClickUnsubscribeUrl
          ? {
              "List-Unsubscribe": `<${input.oneClickUnsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            }
          : undefined,
        html: trackedHtml,
        subject: input.subject,
        text: input.text,
        to: input.subscriberEmail,
      },
      // Hard timeout so a hung provider call cannot pin a worker slot; the
      // job retries with the same idempotency key, so Resend sends once.
      {
        idempotencyKey: input.idempotencyKey,
        signal: AbortSignal.timeout(20_000),
      } as { idempotencyKey: string },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await service.failDelivery(input.idempotencyKey, message);
    throw new ProviderSendError(message, null);
  }

  if (result.error) {
    await service.logIntegrationDelivery({
      error: result.error.message,
      eventId,
      provider: "resend",
      request: {
        subject: input.subject,
        to: input.subscriberEmail,
        store_id: storeId ?? undefined,
      },
      status: "failed",
    });
    await service.failDelivery(input.idempotencyKey, result.error.message);
    const statusCode = (result.error as { statusCode?: number | null })
      .statusCode;
    throw new ProviderSendError(
      result.error.message,
      typeof statusCode === "number" ? statusCode : null,
    );
  }

  await service.logIntegrationDelivery({
    deliveredAt: new Date(),
    eventId,
    provider: "resend",
    request: {
      subject: input.subject,
      to: input.subscriberEmail,
      store_id: storeId ?? undefined,
    },
    response: { message_id: result.data?.id },
    status: "delivered",
  });

  await service.logEmailEvent({
    event_type: "sent",
    flow_run_id: input.flowRunId ?? null,
    flow_step_key: input.flowStepKey ?? null,
    message_id: result.data?.id,
    metadata: {
      ...input.metadata,
      idempotency_key: input.idempotencyKey,
      message_kind: input.messageKind,
      provider: "resend",
      store_id: storeId ?? undefined,
    },
    subscriber_email: input.subscriberEmail,
    template_id: String(input.template.id),
    template_version_id: input.templateVersionId ?? null,
    campaign_id: input.campaignId ?? null,
  });
  await service.completeDelivery(input.idempotencyKey, {
    providerId: result.data?.id,
    state: "sent",
  });
  await recordStoreSend(storeId, input.messageKind).catch(() => undefined);

  return {
    dryRun: false,
    messageId: result.data?.id,
    skipReason: undefined,
    skipped: false,
  };
}

export function buildEmailForStep(
  step: FlowStepEmail,
  template: Record<string, unknown>,
  context: Record<string, unknown>,
  run: Record<string, unknown>,
) {
  const subjectTemplate = step.subject_override ?? String(template.subject);
  let html = renderHandlebarsTemplate(String(template.html_content), context);
  const text =
    typeof template.text_content === "string"
      ? renderHandlebarsTemplate(template.text_content, context)
      : undefined;

  if (step.enable_utm) {
    html = addUtmParameters(html, {
      utm_campaign: step.utm_campaign ?? String(run.flow_id),
      utm_medium: step.utm_medium ?? "flow",
      utm_source: step.utm_source ?? "email",
    });
  }

  return {
    html,
    subject: renderHandlebarsTemplate(subjectTemplate, context),
    text,
  };
}

export function buildUnsubscribeFooter(
  unsubscribeUrl: string,
  storeName = "our store",
  storeUrl?: string,
): string {
  const safeName = escapeHtmlAttribute(storeName.trim() || "our store");
  const safeUnsubscribe = escapeHtmlAttribute(unsubscribeUrl);
  const safeStoreUrl =
    storeUrl && /^https:\/\//i.test(storeUrl)
      ? escapeHtmlAttribute(storeUrl)
      : "";
  const storeLabel = safeStoreUrl
    ? `<a href="${safeStoreUrl}" style="color:#666666;text-decoration:underline;">${safeName}</a>`
    : safeName;
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efefef;border-collapse:collapse;">
  <tr>
    <td style="padding:20px 40px;text-align:center;">
      <p style="margin:0;color:#666666;font-family:'Gill Sans','Gill Sans MT',Arial,sans-serif;font-size:11px;line-height:1.6;">
        You're receiving this because you signed up at ${storeLabel}.<br/>
        <a href="${safeUnsubscribe}" style="color:#1c1c1c;text-decoration:underline;">Unsubscribe</a>
      </p>
    </td>
  </tr>
</table>`;
}

/**
 * Plain-text parts are read by some clients and by spam filters; a marketing
 * text part must carry its own opt-out link.
 */
export function ensureTextUnsubscribe(
  text: string | undefined,
  unsubscribeUrl: string,
  storeName = "our store",
): string | undefined {
  if (!text || !text.trim()) return text;
  if (text.includes(unsubscribeUrl)) return text;
  return `${text.trimEnd()}\n\n--\nYou're receiving this because you signed up at ${storeName.trim() || "our store"}.\nUnsubscribe: ${unsubscribeUrl}\n`;
}

/**
 * True when the rendered HTML already has a brand unsubscribe control.
 *
 * When the send's own unsubscribe URL is passed, only a control that carries
 * this recipient's token counts. Templates imported from Klaviyo or Mailchimp
 * often keep a hard-coded unsubscribe link to the old provider; that link no
 * longer works, so the footer must still be added.
 */
export function htmlHasBrandUnsubscribe(
  html: string,
  unsubscribeUrl?: string,
): boolean {
  if (!html) return false;
  if (unsubscribeUrl) {
    let token: string | null = null;
    try {
      token = new URL(unsubscribeUrl).searchParams.get("token");
    } catch {
      token = null;
    }
    return Boolean(token) && html.includes(token as string);
  }
  // Match common brand controls: button/link copy or an unsubscribe href.
  if (/href=["'][^"']*unsubscribe[^"']*["']/i.test(html)) return true;
  if (
    /<a\b[^>]*>[\s\S]*?\bunsubscribe\b[\s\S]*?<\/a>/i.test(html) ||
    /<button\b[^>]*>[\s\S]*?\bunsubscribe\b[\s\S]*?<\/button>/i.test(html)
  ) {
    return true;
  }
  return false;
}

function escapeHtmlAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function insertBeforeBodyClose(html: string, content: string): string {
  const bodyClose = html.toLowerCase().lastIndexOf("</body>");
  if (bodyClose === -1) {
    return `${html}${content}`;
  }
  return `${html.slice(0, bodyClose)}${content}${html.slice(bodyClose)}`;
}

export function addUtmParameters(
  html: string,
  params: { utm_source: string; utm_medium: string; utm_campaign: string },
): string {
  const query = `utm_source=${encodeURIComponent(params.utm_source)}&utm_medium=${encodeURIComponent(
    params.utm_medium,
  )}&utm_campaign=${encodeURIComponent(params.utm_campaign)}`;

  return html.replace(/href="(https?:\/\/[^"]+)"/gi, (match, url: string) => {
    if (url.includes("unsubscribe") || url.includes("preferences")) {
      return match;
    }

    return `href="${url}${url.includes("?") ? "&" : "?"}${query}"`;
  });
}
