import { NextResponse, type NextRequest } from "next/server";
import { Resend } from "resend";
import { z } from "zod";

import {
  COMMON_MERGE_TAG_EXAMPLES,
  SIGNUP_FORM_SCHEMA_VERSION,
  TRIGGER_CATALOG,
  buildMergeTagContext,
  resolveFlowMessageKind,
  type SegmentRuleGroup,
  isAudienceConfigError,
  resolveCampaignSendAudience,
} from "@ermes/core";
import { queueNames, sendJob } from "@ermes/core/queue";
import {
  defaultTemplateContext,
  renderHandlebarsTemplate,
} from "@ermes/core/render-template";
import { isValidEmail, normalizeEmail } from "@ermes/core/validation";
import {
  ATTRIBUTION_SWEEP_DAYS,
  attributeStoreOrders,
  resyncStoreOrders,
  effectiveDailyCap,
  getMessagingService,
  getRevenueAttributionReport,
  getStoresOverview,
  getStoreBrandKit,
  saveStoreBrandKit,
  requireStoreId,
  getListHygieneRuns,
  getOpsHealth,
  getSendSafety,
  listHygieneSuppressedCount,
  runListHygiene,
  listStores,
  runtimeVersion,
  setSendPause,
  setStoreDailyCap,
  storeSentLast24h,
} from "@ermes/db";
import { getMigrationStatus } from "@ermes/db/migrate";

import { handleRouteError, HttpError, parseBody } from "@/lib/http";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

const runtimeSettingsInput = z
  .object({
    email_from: z.string().email().optional(),
    email_logo_url: z
      .string()
      .trim()
      .refine(
        (value) => !value || /^https:\/\/[^\s]+$/i.test(value),
        "Email logo must be an absolute HTTPS URL",
      )
      .optional(),
    email_sender_name: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "At least one runtime setting is required",
  });

const analyticsMaxRangeMs = 366 * 24 * 60 * 60 * 1000;

function getAnalyticsRange(searchParams: URLSearchParams) {
  const daysValue = searchParams.get("days");
  const fromValue = searchParams.get("from");
  const toValue = searchParams.get("to");

  if (daysValue && (fromValue || toValue)) {
    throw new HttpError("Use either days or from/to for analytics", 400);
  }

  const to = toValue ? new Date(toValue) : new Date();
  let from: Date;
  if (fromValue) {
    from = new Date(fromValue);
  } else {
    const days = daysValue ? Number(daysValue) : 30;
    if (
      !Number.isInteger(days) ||
      days < 1 ||
      days * 24 * 60 * 60 * 1000 > analyticsMaxRangeMs
    ) {
      throw new HttpError("Analytics days must be between 1 and 366", 400);
    }
    from = new Date(to);
    from.setUTCHours(0, 0, 0, 0);
    from.setUTCDate(from.getUTCDate() - (days - 1));
  }

  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) {
    throw new HttpError("Analytics dates must be valid ISO-8601 values", 400);
  }
  if (from.getTime() >= to.getTime()) {
    throw new HttpError("Analytics from date must be before to date", 400);
  }
  if (to.getTime() - from.getTime() > analyticsMaxRangeMs) {
    throw new HttpError("Analytics date range cannot exceed 366 days", 400);
  }

  return { from, to };
}

const resources = {
  "email-campaigns": {
    create: "createEmailCampaigns",
    delete: "deleteEmailCampaigns",
    list: "listEmailCampaigns",
    retrieve: "retrieveEmailCampaign",
    update: "updateEmailCampaigns",
  },
  "email-discount-codes": {
    create: "createEmailDiscountCodes",
    delete: "deleteEmailDiscountCodes",
    list: "listEmailDiscountCodes",
    retrieve: "retrieveEmailDiscountCode",
    update: "updateEmailDiscountCodes",
  },
  "email-events": {
    create: "createEmailEvents",
    delete: "deleteEmailEvents",
    list: "listEmailEvents",
    retrieve: "retrieveEmailEvent",
    update: "updateEmailEvents",
  },
  "email-flow-runs": {
    create: "createEmailFlowRuns",
    delete: "deleteEmailFlowRuns",
    list: "listEmailFlowRuns",
    retrieve: "retrieveEmailFlowRun",
    update: "updateEmailFlowRuns",
  },
  "email-flows": {
    create: "createEmailFlows",
    delete: "deleteEmailFlows",
    list: "listEmailFlows",
    retrieve: "retrieveEmailFlow",
    update: "updateEmailFlows",
  },
  "email-product-watches": {
    create: "createEmailProductWatches",
    delete: "deleteEmailProductWatches",
    list: "listEmailProductWatches",
    retrieve: "retrieveEmailProductWatch",
    update: "updateEmailProductWatches",
  },
  "email-lists": {
    create: "createEmailLists",
    delete: "deleteEmailLists",
    list: "listEmailLists",
    retrieve: "retrieveEmailList",
    update: "updateEmailLists",
  },
  "email-segments": {
    create: "createEmailSegments",
    delete: "deleteEmailSegments",
    list: "listEmailSegments",
    retrieve: "retrieveEmailSegment",
    update: "updateEmailSegments",
  },
  "email-subscribers": {
    create: "createEmailSubscribers",
    delete: "deleteEmailSubscribers",
    list: "listEmailSubscribers",
    retrieve: "retrieveEmailSubscriber",
    update: "updateEmailSubscribers",
  },
  "email-templates": {
    create: "createEmailTemplates",
    delete: "deleteEmailTemplates",
    list: "listEmailTemplates",
    retrieve: "retrieveEmailTemplate",
    update: "updateEmailTemplates",
  },
  "signup-forms": {
    create: "createSignupForms",
    delete: "deleteSignupForms",
    list: "listSignupForms",
    retrieve: "retrieveSignupForm",
    update: "updateSignupForms",
  },
} as const;

export async function dispatchAdminGET(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const path = await getPath(context);
    const service = getMessagingService();

    if (path[0] === "contract" && path.length === 1) {
      return NextResponse.json({
        api_version: 1,
        signup_form_schema_version: SIGNUP_FORM_SCHEMA_VERSION,
        trigger_catalogue: TRIGGER_CATALOG,
      });
    }

    if (path[0] === "stores" && path.length === 1) {
      return NextResponse.json({ stores: await listStores() });
    }

    if (path[0] === "brand-kit" && path.length === 1) {
      const storeId = await requireStoreId(
        request.nextUrl.searchParams.get("store_id") ?? "",
      );
      return NextResponse.json({
        brand_kit: await getStoreBrandKit(storeId),
        store_id: storeId,
      });
    }

    if (path[0] === "stores-overview" && path.length === 1) {
      const range = getAnalyticsRange(request.nextUrl.searchParams);
      return NextResponse.json({
        overview: await getStoresOverview(service, range),
      });
    }

    if (path[0] === "list-hygiene" && path.length === 2) {
      if (path[1] === "preview") {
        // Dry run: what the monthly cleanup would suppress right now.
        const storeId = await requireStoreId(
          request.nextUrl.searchParams.get("store_id") ?? "",
        );
        return NextResponse.json({
          preview: await runListHygiene({ storeId, apply: false }),
        });
      }
      if (path[1] === "runs") {
        const runs = await getListHygieneRuns();
        const stores = await listStores();
        const suppressed = Object.fromEntries(
          await Promise.all(
            stores.map(async (store) => [
              String(store.id),
              await listHygieneSuppressedCount(String(store.id)),
            ]),
          ),
        );
        return NextResponse.json({ runs, suppressed });
      }
    }

    if (path[0] === "ops" && path[1] === "health" && path.length === 2) {
      const [health, migrations] = await Promise.all([
        getOpsHealth(),
        getMigrationStatus(),
      ]);
      return NextResponse.json({
        ...health,
        migrations,
        web: { started_at: webStartedAt, version: runtimeVersion() },
      });
    }

    if (
      path[0] === "email-campaigns" &&
      path[1] &&
      path[2] === "send-preview" &&
      path.length === 3
    ) {
      return NextResponse.json(await campaignSendPreview(path[1]));
    }

    if (path[0] === "analytics") {
      const range = getAnalyticsRange(request.nextUrl.searchParams);
      const storeId = request.nextUrl.searchParams.get("store_id") ?? undefined;
      return NextResponse.json({
        analytics: await service.getDeliverabilityAnalytics({
          ...range,
          storeId,
        }),
      });
    }

    if (path[0] === "revenue-attribution") {
      const range = getAnalyticsRange(request.nextUrl.searchParams);
      const storeId = await requireStoreId(
        request.nextUrl.searchParams.get("store_id") ?? "",
      );
      return NextResponse.json({
        attribution: await getRevenueAttributionReport({
          from: range.from,
          storeId,
          to: range.to,
        }),
      });
    }

    if (path[0] === "sales-analytics") {
      const range = getAnalyticsRange(request.nextUrl.searchParams);
      const storeId = request.nextUrl.searchParams.get("store_id") ?? undefined;
      const windowDays = Number(
        request.nextUrl.searchParams.get("attribution_window_days") || 5,
      );
      return NextResponse.json({
        sales: await service.getSalesAnalytics({
          attributionWindowDays: windowDays,
          from: range.from,
          storeId,
          to: range.to,
        }),
      });
    }

    if (path[0] === "performance-summary") {
      const range = getAnalyticsRange(request.nextUrl.searchParams);
      const storeId = request.nextUrl.searchParams.get("store_id") ?? undefined;
      const windowDays = Number(
        request.nextUrl.searchParams.get("attribution_window_days") || 5,
      );
      return NextResponse.json({
        performance: await service.getPerformanceSummary({
          attributionWindowDays: windowDays,
          from: range.from,
          storeId,
          to: range.to,
        }),
      });
    }

    if (path[0] === "dashboard") {
      const storeId = request.nextUrl.searchParams.get("store_id") ?? undefined;
      return NextResponse.json({
        stats: await service.getDashboardStats(storeId),
      });
    }

    if (path[0] === "settings") {
      return NextResponse.json({ settings: await service.getAdminSettings() });
    }

    if (path[0] === "metrics") {
      return NextResponse.json({
        metrics: await service.listDistinctCommerceEventTypes(),
      });
    }

    if (path[0] === "email-flows" && path[1] && path[2] === "analytics") {
      return NextResponse.json(await service.getFlowAnalytics(path[1]));
    }

    if (
      path[0] === "email-flows" &&
      path[1] &&
      path[2] === "recipients" &&
      path.length === 3
    ) {
      const params = request.nextUrl.searchParams;
      return NextResponse.json(
        await service.listFlowDeliveryHistory(path[1], {
          limit: Number(params.get("limit") || 100),
          offset: Number(params.get("offset") || 0),
          templateId: params.get("template_id") ?? undefined,
        }),
      );
    }

    if (path[0] === "email-campaigns" && path[1] && path[2] === "analytics") {
      return NextResponse.json({
        analytics: await service.getCampaignAnalytics(path[1]),
      });
    }

    if (
      path[0] === "email-campaigns" &&
      path[1] &&
      path[2] === "recipients" &&
      path.length === 3
    ) {
      const params = request.nextUrl.searchParams;
      return NextResponse.json(
        await service.listCampaignDeliveryHistory(path[1], {
          limit: Number(params.get("limit") || 100),
          offset: Number(params.get("offset") || 0),
        }),
      );
    }

    if (path[0] === "email-subscribers" && path[1] === "tags") {
      const storeId = request.nextUrl.searchParams.get("store_id") ?? undefined;
      return NextResponse.json({ tags: await service.getAllTags(storeId) });
    }

    if (
      path[0] === "email-lists" &&
      path[1] &&
      path[2] === "members" &&
      path.length === 3
    ) {
      return NextResponse.json({
        members: await service.listEmailListMembers(path[1], {
          limit: Number(request.nextUrl.searchParams.get("limit") || 100),
        }),
      });
    }

    if (path[0] === "email-subscribers" && path.length === 1) {
      const params = request.nextUrl.searchParams;
      const storeId = params.get("store_id") ?? undefined;
      const q = params.get("q") ?? undefined;
      const limit = params.get("limit");
      const offset = params.get("offset");
      const subscribedParam = params.get("subscribed");
      // Paginated list avoids shipping the full ~5MB subscriber dump to the browser.
      if (limit != null || offset != null || q != null) {
        return NextResponse.json(
          await service.listEmailSubscribersPage({
            limit: limit ? Number(limit) : undefined,
            offset: offset ? Number(offset) : undefined,
            q,
            store_id: storeId,
            subscribed:
              subscribedParam === "true"
                ? true
                : subscribedParam === "false"
                  ? false
                  : undefined,
          }),
        );
      }
      // Legacy unpaginated list — keep a hard cap so Safari/Chrome do not OOM.
      const page = await service.listEmailSubscribersPage({
        limit: 200,
        offset: 0,
        store_id: storeId,
      });
      return NextResponse.json({
        email_subscribers: page.email_subscribers,
        truncated: page.total > page.email_subscribers.length,
        total: page.total,
      });
    }

    if (path[0] === "email-subscribers" && path[1] && path[2] === "timeline") {
      return NextResponse.json(await service.getSubscriberTimeline(path[1]));
    }

    if (path[0] === "email-templates" && path[2] === "preview") {
      const template = await service.retrieveEmailTemplate(path[1]);
      const templateStoreId =
        typeof template.store_id === "string" ? template.store_id : undefined;
      const defaultContext = {
        ...defaultTemplateContext,
        current_year: String(new Date().getFullYear()),
        ...(await service.getEmailTemplateBrandContext(templateStoreId)),
      };
      return NextResponse.json({
        available_variables: Object.keys(defaultContext),
        common_merge_tags: COMMON_MERGE_TAG_EXAMPLES,
        default_context: defaultContext,
        template: {
          category: template.category,
          id: template.id,
          name: template.name,
          subject: template.subject,
          variables: template.variables,
        },
      });
    }

    if (path[0] === "message-suppressions") {
      const filter = Object.fromEntries(request.nextUrl.searchParams.entries());
      return NextResponse.json({
        message_suppressions: await service.listMessageSuppressions(filter),
      });
    }

    const config = getResource(path[0]);
    if (!config) {
      return NextResponse.json(
        { message: "Unknown admin resource" },
        { status: 404 },
      );
    }

    if (path[1]) {
      const row = await callService(service, config.retrieve, path[1]);
      return NextResponse.json({ [singular(path[0])]: row });
    }

    const filter = Object.fromEntries(request.nextUrl.searchParams.entries());
    const rows = await callService(service, config.list, filter);
    return NextResponse.json({ [collectionKey(path[0])]: rows });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function dispatchAdminPOST(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const path = await getPath(context);
    const body = await parseBody(request);
    const service = getMessagingService();

    if (path[0] === "brand-kit" && path.length === 1) {
      const storeId = await requireStoreId(
        typeof body.store_id === "string" ? body.store_id : "",
      );
      const { store_id: _ignored, ...kit } = body;
      try {
        return NextResponse.json({
          brand_kit: await saveStoreBrandKit(storeId, kit),
          store_id: storeId,
        });
      } catch (error) {
        if (error instanceof z.ZodError) {
          const issue = error.issues[0];
          throw new HttpError(
            `${issue?.path.join(".") ?? "brand_kit"}: ${issue?.message ?? "invalid"}`,
            400,
          );
        }
        throw error;
      }
    }

    if (path[0] === "revenue-attribution" && path[1] === "recompute") {
      const storeId = await requireStoreId(
        typeof body.store_id === "string" ? body.store_id : "",
      );
      // resync_orders: re-import the store's orders from Shopify first (the
      // next connector pass), e.g. to backfill discount codes on old orders.
      const resyncQueued =
        body.resync_orders === true ? await resyncStoreOrders(storeId) : false;
      const result = await attributeStoreOrders({
        since: new Date(Date.now() - ATTRIBUTION_SWEEP_DAYS * 86400000),
        storeId,
      });
      return NextResponse.json({
        ok: true,
        ...result,
        resync_orders_queued: resyncQueued,
      });
    }

    if (path[0] === "sales-analytics" && path[1] === "recompute") {
      const storeId =
        typeof body.store_id === "string" ? body.store_id : undefined;
      if (!storeId) {
        throw new HttpError("store_id is required", 400);
      }
      await service.recomputeSubscriberSpend({ storeId });
      const range = {
        from: new Date(Date.now() - 90 * 86400000),
        to: new Date(),
      };
      const sales = await service.getSalesAnalytics({
        attributionWindowDays: 5,
        from: range.from,
        persistAttribution: true,
        storeId,
        to: range.to,
      });
      return NextResponse.json({ ok: true, sales });
    }

    if (path[0] === "email-templates" && path[1] && path[2] === "preview") {
      const template = await service.retrieveEmailTemplate(path[1]);
      const templateStoreId =
        typeof template.store_id === "string" ? template.store_id : undefined;
      const bodyContext =
        (body.context as Record<string, unknown> | undefined) ?? {};
      const contextData = {
        ...defaultTemplateContext,
        ...bodyContext,
        ...buildMergeTagContext({
          email:
            typeof bodyContext.email === "string"
              ? bodyContext.email
              : String(defaultTemplateContext.email),
          first_name:
            typeof bodyContext.first_name === "string"
              ? bodyContext.first_name
              : String(defaultTemplateContext.first_name),
          last_name:
            typeof bodyContext.last_name === "string"
              ? bodyContext.last_name
              : String(defaultTemplateContext.last_name),
          properties:
            typeof bodyContext.person === "object" && bodyContext.person
              ? (bodyContext.person as Record<string, unknown>)
              : undefined,
          event:
            typeof bodyContext.event === "object" && bodyContext.event
              ? (bodyContext.event as Record<string, unknown>)
              : undefined,
        }),
        current_year: String(new Date().getFullYear()),
        ...(await service.getEmailTemplateBrandContext(templateStoreId)),
      };

      return NextResponse.json({
        common_merge_tags: COMMON_MERGE_TAG_EXAMPLES,
        context_used: contextData,
        preview: {
          html: renderHandlebarsTemplate(
            String(template.html_content),
            contextData,
          ),
          subject: renderHandlebarsTemplate(
            String(template.subject),
            contextData,
          ),
          text:
            typeof template.text_content === "string"
              ? renderHandlebarsTemplate(template.text_content, contextData)
              : null,
        },
        template: {
          category: template.category,
          id: template.id,
          is_active: template.is_active,
          name: template.name,
          variables: template.variables,
        },
      });
    }

    if (path[0] === "email-templates" && path[1] && path[2] === "send-test") {
      return await sendTestEmail(path[1], body);
    }

    if (path[0] === "email-campaigns" && path[1] === "preview-audience") {
      const filter =
        (body.filter as Record<string, unknown> | null | undefined) ?? null;
      const storeId =
        typeof body.store_id === "string"
          ? body.store_id
          : typeof body.storeId === "string"
            ? body.storeId
            : undefined;
      return NextResponse.json(
        await service.previewCampaignAudience(filter, storeId),
      );
    }

    if (
      path[0] === "email-lists" &&
      path[1] &&
      path[2] === "members" &&
      path.length === 3
    ) {
      const emails = Array.isArray(body.emails)
        ? body.emails.map(String)
        : typeof body.email === "string"
          ? [body.email]
          : [];
      if (body.action === "remove") {
        return NextResponse.json(
          await service.removeEmailListMembers(path[1], emails),
        );
      }
      return NextResponse.json(
        await service.addEmailListMembers(
          path[1],
          emails,
          typeof body.store_id === "string" ? body.store_id : undefined,
        ),
      );
    }

    if (path[0] === "email-segments" && path[1] === "preview") {
      const rules = body.rules as SegmentRuleGroup;
      if (
        !rules ||
        !Array.isArray(rules.conditions) ||
        !["all", "any"].includes(rules.match)
      ) {
        return NextResponse.json(
          { message: "Valid segment rules are required" },
          { status: 400 },
        );
      }
      const storeId =
        typeof body.store_id === "string"
          ? body.store_id
          : typeof body.storeId === "string"
            ? body.storeId
            : undefined;
      return NextResponse.json(
        await service.previewEmailSegment(rules, storeId),
      );
    }

    if (path[0] === "email-campaigns" && path[1] && path[2] === "send-test") {
      return await sendCampaignTestEmail(path[1], body);
    }

    if (path[0] === "email-campaigns" && path[1] && path[2] === "duplicate") {
      return NextResponse.json({
        email_campaign: await service.duplicateEmailCampaign(path[1]),
      });
    }

    if (path[0] === "email-flows" && path[1] && path[2] === "duplicate") {
      return NextResponse.json({
        email_flow: await service.duplicateEmailFlow(path[1]),
      });
    }

    if (path[0] === "email-templates" && path[1] && path[2] === "duplicate") {
      return NextResponse.json({
        email_template: await service.duplicateEmailTemplate(path[1]),
      });
    }

    if (path[0] === "list-hygiene" && path[1] === "run" && path.length === 2) {
      const storeId = await requireStoreId(
        typeof body.store_id === "string" ? body.store_id : "",
      );
      return NextResponse.json({
        run: await runListHygiene({ storeId, apply: true }),
      });
    }

    if (path[0] === "ops" && path[1] === "pause" && path.length === 2) {
      if (typeof body.paused !== "boolean")
        throw new HttpError("paused (boolean) is required", 400);
      const storeId =
        typeof body.store_id === "string" && body.store_id
          ? body.store_id
          : null;
      if (!storeId && body.scope !== "all")
        throw new HttpError("store_id or scope=all is required", 400);
      const safety = await setSendPause({
        actor: request.headers.get("x-ops-actor-email") ?? "admin",
        paused: body.paused,
        reason:
          typeof body.reason === "string" ? body.reason.slice(0, 300) : null,
        storeId,
      });
      return NextResponse.json({ send_safety: safety });
    }

    if (path[0] === "ops" && path[1] === "cap" && path.length === 2) {
      if (typeof body.store_id !== "string" || !body.store_id)
        throw new HttpError("store_id is required", 400);
      const cap =
        body.daily_cap === null || body.daily_cap === ""
          ? null
          : Number(body.daily_cap);
      try {
        return NextResponse.json({
          send_safety: await setStoreDailyCap(body.store_id, cap),
        });
      } catch (error) {
        throw new HttpError(
          error instanceof Error ? error.message : "Invalid cap",
          400,
        );
      }
    }

    if (path[0] === "email-campaigns" && path[1] && path[2] === "send") {
      const campaignId = path[1];
      const campaign = await service.retrieveEmailCampaign(campaignId);
      const status = String(campaign.status);
      if (!["draft", "failed"].includes(status)) {
        throw new HttpError(
          status === "scheduled"
            ? "Campaign is already scheduled"
            : "Campaign can no longer be queued",
          409,
        );
      }

      const scheduledAt = campaign.scheduled_at
        ? new Date(String(campaign.scheduled_at))
        : null;
      if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
        throw new HttpError("Campaign schedule is invalid", 400);
      }

      try {
        // Refuse up front (before freezing a send revision) instead of
        // failing later in the worker.
        resolveCampaignSendAudience({ campaign, revision: null });
      } catch (error) {
        if (isAudienceConfigError(error)) {
          throw new HttpError(
            "Campaign audience is not set. Choose All subscribers or at least one tag, segment or list.",
            400,
          );
        }
        throw error;
      }
      // Safety net: the operator must confirm the store and the audience size
      // they saw. A stale confirmation (audience changed) is refused.
      const preview = await campaignSendPreview(campaignId);
      const confirmedCount = Number(body.confirm_recipient_count);
      if (
        body.confirm_store_id !== preview.store_id ||
        !Number.isInteger(confirmedCount) ||
        confirmedCount < 0
      ) {
        throw new HttpError(
          "Confirm the store and recipient count before sending",
          428,
        );
      }
      if (!confirmationMatches(confirmedCount, preview.recipient_count)) {
        throw new HttpError(
          `Audience changed: now ${preview.recipient_count} recipients (you confirmed ${confirmedCount}). Review again.`,
          409,
        );
      }
      if (preview.recipient_count === 0) {
        throw new HttpError("Campaign audience is empty", 400);
      }
      await service.ensureCampaignSendRevision(campaignId);
      await service.updateEmailCampaigns({
        confirmed_at: new Date(),
        confirmed_by: request.headers.get("x-ops-actor-email") ?? "admin",
        confirmed_recipient_count: preview.recipient_count,
        id: campaignId,
        status: "scheduled",
      });

      const dueNow = !scheduledAt || scheduledAt.getTime() <= Date.now();
      const jobId = dueNow
        ? await sendJob(
            queueNames.sendCampaign,
            { campaignId },
            {
              singletonKey: campaignId,
              singletonSeconds: 60,
            },
          )
        : undefined;
      return NextResponse.json({
        job_id: jobId,
        message: dueNow ? "Campaign queued" : "Campaign scheduled",
        scheduled_at: scheduledAt?.toISOString() ?? null,
        status: "scheduled",
      });
    }

    if (path[0] === "email-campaigns" && path[1] && path[2] === "cancel") {
      const campaignId = path[1];
      const campaign = await service.retrieveEmailCampaign(campaignId);
      const scheduledAt = campaign.scheduled_at
        ? new Date(String(campaign.scheduled_at))
        : null;
      if (
        campaign.status !== "scheduled" ||
        !scheduledAt ||
        scheduledAt.getTime() <= Date.now()
      ) {
        throw new HttpError(
          "Only a campaign that has not reached its send time can be cancelled",
          409,
        );
      }
      const cancelled = await service.updateEmailCampaigns({
        audience_snapshotted_at: null,
        confirmed_at: null,
        confirmed_by: null,
        confirmed_recipient_count: null,
        id: campaignId,
        scheduled_at: null,
        send_revision_id: null,
        status: "draft",
      });
      return NextResponse.json({
        campaign: cancelled,
        message: "Campaign schedule cancelled",
      });
    }

    if (path[0] === "email-flows" && path[1] === "test-trigger") {
      const email =
        typeof body.email === "string" ? normalizeEmail(body.email) : "";
      if (!email || !isValidEmail(email)) {
        return NextResponse.json(
          { message: "Valid email is required" },
          { status: 400 },
        );
      }

      const storeId =
        typeof body.store_id === "string"
          ? body.store_id
          : typeof body.storeId === "string"
            ? body.storeId
            : undefined;

      if (typeof body.flow_id === "string" && body.flow_id) {
        const flow = await service.retrieveEmailFlow(body.flow_id);
        const flowStoreId =
          typeof flow.store_id === "string" ? flow.store_id : storeId;
        if (!flowStoreId) {
          return NextResponse.json(
            { message: "store_id is required" },
            { status: 400 },
          );
        }
        const contextData = {
          ...defaultTemplateContext,
          ...((body.context as Record<string, unknown> | undefined) ?? {}),
          email,
          store_id: flowStoreId,
          ...(await service.getEmailTemplateBrandContext(flowStoreId)),
        };
        const result = await service.triggerFlow(
          body.flow_id,
          email,
          contextData,
          resolveFlowMessageKind(flow.message_kind, "marketing"),
        );
        return NextResponse.json({ results: [result] });
      }

      if (!storeId) {
        return NextResponse.json(
          { message: "store_id is required to test-trigger by event" },
          { status: 400 },
        );
      }
      const contextData = {
        ...defaultTemplateContext,
        ...((body.context as Record<string, unknown> | undefined) ?? {}),
        email,
        store_id: storeId,
        ...(await service.getEmailTemplateBrandContext(storeId)),
      };
      const triggerEvent =
        typeof body.trigger_event === "string"
          ? body.trigger_event
          : "order.placed";
      const results = await service.triggerFlowsForEvent(
        triggerEvent,
        email,
        contextData,
        "transactional",
      );
      return NextResponse.json({ results });
    }

    if (path[0] === "message-suppressions") {
      const email =
        typeof body.email === "string" ? normalizeEmail(body.email) : "";
      const reason = typeof body.reason === "string" ? body.reason : "manual";
      const source =
        typeof body.source === "string" && body.source ? body.source : "admin";

      if (!email || !isValidEmail(email)) {
        return NextResponse.json(
          { message: "Valid email is required" },
          { status: 400 },
        );
      }

      if (!["bounce", "complaint", "manual", "unsubscribe"].includes(reason)) {
        return NextResponse.json(
          { message: "Invalid suppression reason" },
          { status: 400 },
        );
      }

      const storeId =
        typeof body.store_id === "string"
          ? body.store_id
          : typeof body.storeId === "string"
            ? body.storeId
            : undefined;
      if (!storeId) {
        return NextResponse.json(
          { message: "store_id is required" },
          { status: 400 },
        );
      }
      const suppression = await service.recordSuppression(
        email,
        reason as "bounce" | "complaint" | "manual" | "unsubscribe",
        source,
        storeId,
      );
      return NextResponse.json(
        { message_suppression: suppression },
        { status: 201 },
      );
    }

    const config = getResource(path[0]);
    if (!config) {
      return NextResponse.json(
        { message: "Unknown admin resource" },
        { status: 404 },
      );
    }

    if (path[0] === "email-campaigns") {
      body.status = "draft";
      for (const field of [
        "audience_snapshotted_at",
        "failed_count",
        "recipient_count",
        "send_revision_id",
        "sent_at",
        "sent_count",
      ]) {
        delete body[field];
      }
    }
    const created = (await callService(service, config.create, [
      body,
    ])) as Record<string, unknown>[];
    return NextResponse.json(
      { [singular(path[0])]: created[0] },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function dispatchAdminDELETE(
  _request: NextRequest,
  context: RouteContext,
) {
  try {
    const path = await getPath(context);
    const config = getResource(path[0]);

    if (path[0] === "message-suppressions" && path[1]) {
      const suppression = await getMessagingService().clearSuppressionById(
        path[1],
      );
      return NextResponse.json({
        message_suppression: suppression,
        success: Boolean(suppression),
      });
    }

    if (!config || !path[1]) {
      return NextResponse.json(
        { message: "Unknown admin resource" },
        { status: 404 },
      );
    }

    await callService(getMessagingService(), config.delete, path[1]);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function dispatchAdminUpdate(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const path = await getPath(context);
    if (path[0] === "settings" && path.length === 1) {
      const body = runtimeSettingsInput.parse(await parseBody(request));
      const service = getMessagingService();
      await service.updateRuntimeSettings({
        emailFrom: body.email_from,
        emailLogoUrl: body.email_logo_url,
        emailSenderName: body.email_sender_name,
      });
      return NextResponse.json({ settings: await service.getAdminSettings() });
    }
    const config = getResource(path[0]);
    if (!config || !path[1]) {
      return NextResponse.json(
        { message: "Unknown admin resource" },
        { status: 404 },
      );
    }

    const body = await parseBody(request);
    if (
      path[0] === "email-campaigns" &&
      [
        "audience_snapshotted_at",
        "failed_count",
        "recipient_count",
        "send_revision_id",
        "sent_at",
        "sent_count",
        "status",
      ].some((field) => field in body)
    ) {
      throw new HttpError(
        "Use the campaign send or cancel action to change lifecycle state",
        400,
      );
    }
    const updated = await callService(getMessagingService(), config.update, {
      ...body,
      id: path[1],
    });

    return NextResponse.json({ [singular(path[0])]: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}

const webStartedAt = new Date().toISOString();

/** Confirmation may drift by a few people between preview and click. */
export function confirmationMatches(confirmed: number, actual: number) {
  return (
    Math.abs(actual - confirmed) <= Math.max(5, Math.ceil(confirmed * 0.02))
  );
}

async function campaignSendPreview(campaignId: string) {
  const service = getMessagingService();
  const campaign = await service.retrieveEmailCampaign(campaignId);
  const storeId = String(campaign.store_id);
  let recipientCount = 0;
  let audienceError: string | null = null;
  try {
    const filter = resolveCampaignSendAudience({ campaign, revision: null });
    recipientCount = (await service.previewCampaignAudience(filter, storeId))
      .count;
  } catch (error) {
    if (!isAudienceConfigError(error)) throw error;
    audienceError = "Campaign audience is not set";
  }
  const [stores, safety, sent24h] = await Promise.all([
    listStores(),
    getSendSafety(),
    storeSentLast24h(storeId),
  ]);
  const store = stores.find((row) => row.id === storeId);
  const cap = await effectiveDailyCap(storeId, safety);
  return {
    audience_error: audienceError,
    cap_remaining: Math.max(0, cap.cap - sent24h),
    daily_cap: cap.cap,
    daily_cap_explicit: cap.explicit,
    delivery_enabled: store?.deliveryEnabled ?? false,
    global_paused: safety.global_paused,
    recipient_count: recipientCount,
    sent_24h: sent24h,
    store_id: storeId,
    store_name: store?.name ?? storeId,
    store_paused: safety.stores[storeId]?.paused === true,
  };
}

export async function auditMutation(
  request: NextRequest,
  context: RouteContext,
  actorEmail: string,
  response: Response,
) {
  const path = await getPath(context);
  await getMessagingService()
    .recordAdminAudit({
      action: request.method.toUpperCase(),
      actorEmail,
      outcome: response.ok ? "success" : `http_${response.status}`,
      requestId: request.headers.get("x-request-id") ?? crypto.randomUUID(),
      resourceId: path[1],
      resourceType: path[0] ?? "unknown",
    })
    .catch(() => undefined);
}

async function sendTestEmail(
  templateId: string,
  body: Record<string, unknown>,
) {
  const email =
    typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!email || !isValidEmail(email)) {
    return NextResponse.json(
      { message: "Valid email is required" },
      { status: 400 },
    );
  }
  const requestId =
    typeof body.request_id === "string" &&
    /^[a-zA-Z0-9_-]{8,128}$/.test(body.request_id)
      ? body.request_id
      : undefined;
  if (!requestId) {
    return NextResponse.json(
      { message: "Valid request_id is required" },
      { status: 400 },
    );
  }

  const service = getMessagingService();
  const template = await service.retrieveEmailTemplate(templateId);
  const runtime = await service.getRuntimeSettings();
  const storeId =
    typeof body.store_id === "string"
      ? body.store_id
      : typeof body.storeId === "string"
        ? body.storeId
        : typeof template.store_id === "string"
          ? template.store_id
          : undefined;
  if (!storeId) {
    return NextResponse.json(
      { message: "store_id is required to send test email" },
      { status: 400 },
    );
  }
  const bodyContext =
    (body.context as Record<string, unknown> | undefined) ?? {};
  const contextData = {
    ...defaultTemplateContext,
    ...bodyContext,
    ...buildMergeTagContext({
      email,
      first_name:
        typeof bodyContext.first_name === "string"
          ? bodyContext.first_name
          : undefined,
      last_name:
        typeof bodyContext.last_name === "string"
          ? bodyContext.last_name
          : undefined,
      properties:
        typeof bodyContext.person === "object" && bodyContext.person
          ? (bodyContext.person as Record<string, unknown>)
          : undefined,
      event:
        typeof bodyContext.event === "object" && bodyContext.event
          ? (bodyContext.event as Record<string, unknown>)
          : undefined,
    }),
    current_year: String(new Date().getFullYear()),
    ...(await service.getEmailTemplateBrandContext(runtime, storeId)),
  };

  const subjectSource =
    typeof bodyContext.subject_override === "string" &&
    bodyContext.subject_override.trim()
      ? bodyContext.subject_override
      : String(template.subject);
  const subject = `[TEST] ${renderHandlebarsTemplate(subjectSource, contextData)}`;
  const html = renderHandlebarsTemplate(
    String(template.html_content),
    contextData,
  );

  const delivery = await service.resolveDeliveryAccount(storeId);
  const senderName = delivery.senderName || runtime.emailSenderName;
  const senderEmail = delivery.senderEmail || runtime.emailFrom;
  const result = await new Resend(delivery.apiKey).emails.send(
    {
      from: `${senderName} <${senderEmail}>`,
      html,
      subject,
      to: email,
    },
    { idempotencyKey: `template-test/${templateId}/${requestId}` },
  );

  if (result.error) {
    return NextResponse.json(
      { error: result.error.message, message: "Failed to send test email" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    message: `Test email sent to ${email}`,
    message_id: result.data?.id,
    success: true,
  });
}

async function sendCampaignTestEmail(
  campaignId: string,
  body: Record<string, unknown>,
) {
  const email =
    typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!email || !isValidEmail(email)) {
    return NextResponse.json(
      { message: "Valid email is required" },
      { status: 400 },
    );
  }
  const requestId =
    typeof body.request_id === "string" &&
    /^[a-zA-Z0-9_-]{8,128}$/.test(body.request_id)
      ? body.request_id
      : undefined;
  if (!requestId) {
    return NextResponse.json(
      { message: "Valid request_id is required" },
      { status: 400 },
    );
  }

  const service = getMessagingService();
  const campaign = await service.retrieveEmailCampaign(campaignId);
  const template = await service.retrieveEmailTemplate(
    String(campaign.template_id),
  );
  const runtime = await service.getRuntimeSettings();
  const storeId =
    typeof campaign.store_id === "string" ? campaign.store_id : undefined;
  if (!storeId) {
    return NextResponse.json(
      { message: "Campaign is missing store_id" },
      { status: 400 },
    );
  }
  const bodyContext =
    (body.context as Record<string, unknown> | undefined) ?? {};
  const campaignContext =
    (campaign.context as Record<string, unknown> | null) ?? {};
  const contextData = {
    ...defaultTemplateContext,
    ...campaignContext,
    ...bodyContext,
    ...buildMergeTagContext({
      email,
      first_name:
        typeof bodyContext.first_name === "string"
          ? bodyContext.first_name
          : typeof campaignContext.first_name === "string"
            ? campaignContext.first_name
            : undefined,
      last_name:
        typeof bodyContext.last_name === "string"
          ? bodyContext.last_name
          : typeof campaignContext.last_name === "string"
            ? campaignContext.last_name
            : undefined,
      properties:
        typeof bodyContext.person === "object" && bodyContext.person
          ? (bodyContext.person as Record<string, unknown>)
          : undefined,
      event:
        typeof bodyContext.event === "object" && bodyContext.event
          ? (bodyContext.event as Record<string, unknown>)
          : campaignContext,
    }),
    current_year: String(new Date().getFullYear()),
    ...(await service.getEmailTemplateBrandContext(runtime, storeId)),
  };

  const subject = `[TEST] ${renderHandlebarsTemplate(String(campaign.subject || template.subject), contextData)}`;
  const html = renderHandlebarsTemplate(
    String(template.html_content),
    contextData,
  );

  const delivery = await service.resolveDeliveryAccount(storeId);
  const senderName = delivery.senderName || runtime.emailSenderName;
  const senderEmail = delivery.senderEmail || runtime.emailFrom;
  const result = await new Resend(delivery.apiKey).emails.send(
    {
      from: `${senderName} <${senderEmail}>`,
      html,
      subject,
      to: email,
    },
    { idempotencyKey: `campaign-test/${campaignId}/${requestId}` },
  );

  if (result.error) {
    return NextResponse.json(
      { error: result.error.message, message: "Failed to send campaign test" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    message: `Campaign test sent to ${email}`,
    message_id: result.data?.id,
    success: true,
  });
}

async function getPath(context: RouteContext) {
  const params = await context.params;
  return params.path ?? [];
}

function getResource(resource: string | undefined) {
  if (!resource || !(resource in resources)) {
    return null;
  }

  return resources[resource as keyof typeof resources];
}

function callService(service: unknown, method: string, ...args: unknown[]) {
  return (service as Record<string, (...methodArgs: unknown[]) => unknown>)[
    method
  ](...args);
}

function collectionKey(resource: string) {
  return resource.replaceAll("-", "_");
}

function singular(resource: string) {
  if (resource.endsWith("ies")) {
    return resource.slice(0, -3).replaceAll("-", "_") + "y";
  }

  if (resource.endsWith("s")) {
    return resource.slice(0, -1).replaceAll("-", "_");
  }

  return resource.replaceAll("-", "_");
}
