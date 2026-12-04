import { createHash } from "node:crypto";

import type { NextRequest } from "next/server";
import { Resend } from "resend";

import { isValidEmail, normalizeEmail } from "@ermes/core";
import { getMessagingService } from "@ermes/db";

import { parseBody, redirectOrJson } from "@/lib/http";
import { enforcePublicRateLimit } from "@/lib/public-security";

export const dynamic = "force-dynamic";

const genericResponse = {
  message:
    "If that address is subscribed, a secure preferences link will arrive shortly.",
  success: true,
};

export async function POST(request: NextRequest) {
  const body = await parseBody(request);
  const email =
    typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const requestedStoreId =
    typeof body.store_id === "string"
      ? body.store_id
      : typeof body.storeId === "string"
        ? body.storeId
        : undefined;
  if (!email || !isValidEmail(email)) {
    return redirectOrJson(
      request,
      { ...genericResponse, status: "link-sent" },
      "/preferences",
    );
  }

  const rateLimited = await enforcePublicRateLimit(
    request,
    "preference-link",
    email,
  );
  if (rateLimited) return rateLimited;
  const service = getMessagingService();
  const matches = await service.listEmailSubscribers({
    email,
    ...(requestedStoreId ? { store_id: requestedStoreId } : {}),
  });
  // Hard isolation: only auto-send when exactly one store match (or an explicit store).
  const subscriber =
    matches.length === 1
      ? matches[0]
      : requestedStoreId
        ? matches.find((row) => row.store_id === requestedStoreId)
        : undefined;
  const storeId =
    typeof subscriber?.store_id === "string" ? subscriber.store_id : undefined;
  const delivery = storeId
    ? await service.resolveDeliveryAccount(storeId).catch(() => null)
    : null;
  if (subscriber && storeId && delivery) {
    const runtime = await service.getRuntimeSettings();
    const { token } = await service.createEmailPreferenceLink(
      email,
      "preferences",
      { storeId },
    );
    const baseUrl = process.env.APP_URL?.replace(/\/$/, "");
    if (!baseUrl) {
      throw new Error("APP_URL is required to send preference links");
    }
    const url = `${baseUrl}/preferences?token=${encodeURIComponent(token)}`;
    const hour = Math.floor(Date.now() / (60 * 60 * 1000));
    const targetHash = createHash("sha256")
      .update(`${storeId}:${email}`)
      .digest("hex")
      .slice(0, 24);
    const senderName = delivery.senderName || runtime.emailSenderName;
    const senderEmail = delivery.senderEmail || runtime.emailFrom;
    await new Resend(delivery.apiKey).emails
      .send(
        {
          from: `${senderName} <${senderEmail}>`,
          html: `<p>Use the secure link below to manage your email preferences.</p><p><a href="${url}">Manage email preferences</a></p>`,
          subject: "Your secure email preferences link",
          to: email,
        },
        { idempotencyKey: `preference-link/${targetHash}/${hour}` },
      )
      .catch(() => undefined);
  }
  return redirectOrJson(
    request,
    { ...genericResponse, status: "link-sent" },
    "/preferences",
  );
}
