import {
  ATTRIBUTION_MODEL,
  ATTRIBUTION_WINDOW_DAYS,
  attributeStoreOrders,
  attributionTotalsBySource,
} from "./attribution.js";
import { humanEngagementSql } from "./engagement-sql.js";
import { installationRow } from "./installation.js";
import {
  primaryStoreId,
  requireStoreId,
  resolveStoreId,
  resolveStrictStoreId,
  StoreScopeError,
  storeDeliveryCredentials,
  storeRow,
} from "./stores.js";
import { createHash, randomBytes } from "node:crypto";

import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";

import {
  type CampaignFilter,
  compileEmailDocument,
  createId,
  evaluateSegmentRules,
  evaluateTriggerConditions,
  type FlowStep,
  type FlowTriggerResult,
  getFlowReentryDecision,
  getSuppressionDecision,
  type MessageKind,
  normalizeEmail,
  queueNames,
  resolveFlowMessageKind,
  selectStandardFlowRecipes,
  sendJob,
  type SegmentRuleGroup,
  type SignupFormType,
  type SubscriberProperties,
  type TriggerConditionInput,
  validateFlowSteps,
  brandKitTemplateContext,
  DEFAULT_BRAND_KIT,
  normalizeBrandKit,
} from "@ermes/core";

import { getDb, type EilishMessagingDb } from "./client.js";
import {
  adminAuditLogs,
  commerceEvents,
  emailCampaignRevisions,
  emailCampaignRecipients,
  emailCampaigns,
  emailConsentEvents,
  emailDeliveryLedger,
  emailDiscountCodes,
  emailEvents,
  emailFlowVersions,
  emailFlowRuns,
  emailFlows,
  emailMarketingSendStates,
  emailPreferenceLinks,
  emailProductWatches,
  emailListMembers,
  emailLists,
  emailSegmentMembers,
  emailSegments,
  emailSubscribers,
  emailTemplates,
  emailTemplateVersions,
  integrationDeliveries,
  messageSuppressions,
  publicRateLimits,
  runtimeSettings,
  signupForms,
  signupFormVersions,
} from "./schema.js";

type AnyRecord = Record<string, unknown>;
type RowInput = AnyRecord | AnyRecord[];
type UpdateRowsResult<T extends RowInput> = T extends AnyRecord[]
  ? AnyRecord[]
  : AnyRecord | undefined;
// Drizzle keeps strong table types for concrete queries, but this service selects
// several tables dynamically through one CRUD helper. Keep the loose casts local
// to that helper instead of weakening the public service surface.
type DynamicTable = any;
type DynamicColumn = any;

/** Hard-isolation: messaging writes must name a store; never fall back to primary. */
function requireMessagingStoreId(row: AnyRecord, label = "record"): string {
  const storeId =
    typeof row.store_id === "string" && row.store_id
      ? row.store_id
      : typeof row.storeId === "string" && row.storeId
        ? row.storeId
        : null;
  if (!storeId) {
    throw new Error(`store_id is required for ${label}`);
  }
  return storeId;
}

export interface MessagingRuntimeSettings {
  emailFrom: string;
  emailLogoUrl: string;
  emailSenderName: string;
  source: "database" | "environment" | "defaults";
}

export interface MessagingRuntimeSettingsUpdate {
  emailFrom?: string;
  emailLogoUrl?: string;
  emailSenderName?: string;
}

const RUNTIME_SETTING_KEYS = {
  emailFrom: "email_from",
  emailLogoUrl: "email_logo_url",
  emailSenderName: "email_sender_name",
} as const;

const runtimeDefaults = {
  emailFrom: "hello@example.com",
  emailLogoUrl: "",
  emailSenderName: "Your store",
};

const PREFERENCE_LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const PREFERENCE_LINK_TTL_SECONDS = 365 * 24 * 60 * 60;

function preferenceLinkTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function runtimeString(value: unknown, allowEmpty = false) {
  return typeof value === "string" && (allowEmpty || value.length > 0)
    ? value
    : undefined;
}

function rowsFromExecute<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    return Array.isArray(rows) ? (rows as T[]) : [];
  }
  return [];
}

function engagementSentAt(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function isValidEmailLogoUrl(value: string) {
  if (!value) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function applyStandardEmailStepSafety(
  currentSteps: unknown,
  recipeSteps: FlowStep[],
): { changed: boolean; steps: FlowStep[] } {
  const current = Array.isArray(currentSteps)
    ? (currentSteps as FlowStep[])
    : [];
  const recipeEmailSteps = new Map(
    recipeSteps
      .filter((step) => step.type === "email")
      .map((step) => [step.step_id ?? step.template_id, step]),
  );
  let changed = false;

  const merge = (steps: FlowStep[]): FlowStep[] =>
    steps.map((step) => {
      if (step.type === "condition") {
        const trueBranch = merge(step.true_branch ?? []);
        const falseBranch = merge(step.false_branch ?? []);
        if (
          JSON.stringify(trueBranch) !==
            JSON.stringify(step.true_branch ?? []) ||
          JSON.stringify(falseBranch) !==
            JSON.stringify(step.false_branch ?? [])
        ) {
          changed = true;
          return {
            ...step,
            false_branch: falseBranch,
            true_branch: trueBranch,
          };
        }
        return step;
      }
      if (step.type !== "email") {
        return step;
      }

      const recipeStep = recipeEmailSteps.get(step.step_id ?? step.template_id);
      if (!recipeStep || recipeStep.type !== "email") {
        return step;
      }
      const next = {
        ...step,
        skip_if_event_types_since_start:
          recipeStep.skip_if_event_types_since_start,
        skip_if_event_types_since_start_order_scoped:
          recipeStep.skip_if_event_types_since_start_order_scoped,
        skip_recently_emailed: recipeStep.skip_recently_emailed,
        skip_recently_emailed_hours: recipeStep.skip_recently_emailed_hours,
      };
      if (JSON.stringify(next) !== JSON.stringify(step)) {
        changed = true;
      }
      return next;
    });

  const steps = merge(current);
  return { changed, steps };
}

const deliverabilityEventTypes = [
  "sent",
  "delivered",
  "opened",
  "clicked",
  "bounced",
  "complained",
] as const;

type DeliverabilityEventType = (typeof deliverabilityEventTypes)[number];
type DeliverabilityCounts = Record<
  DeliverabilityEventType | "unsubscribed",
  number
>;

function isDeliverabilityEventType(
  value: string,
): value is DeliverabilityEventType {
  return deliverabilityEventTypes.includes(value as DeliverabilityEventType);
}

function emptyDeliverabilityCounts(): DeliverabilityCounts {
  return {
    bounced: 0,
    clicked: 0,
    complained: 0,
    delivered: 0,
    opened: 0,
    sent: 0,
    unsubscribed: 0,
  };
}

function deliverabilityRate(count: number, sent: number) {
  return sent > 0 ? Math.round((count / sent) * 1000) / 10 : 0;
}

function withDeliverabilityRates(counts: DeliverabilityCounts) {
  return {
    ...counts,
    bounce_rate: deliverabilityRate(counts.bounced, counts.sent),
    click_rate: deliverabilityRate(counts.clicked, counts.sent),
    complaint_rate: deliverabilityRate(counts.complained, counts.sent),
    delivery_rate: deliverabilityRate(counts.delivered, counts.sent),
    open_rate: deliverabilityRate(counts.opened, counts.sent),
    unsubscribe_rate: deliverabilityRate(counts.unsubscribed, counts.sent),
  };
}

/** Store-scoped copy of a recipe flow/template id (stable per store). */
export function storeScopedRecipeId(baseId: string, storeId: string) {
  const suffix = storeId
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-12)
    .toLowerCase();
  return `${baseId}__${suffix}`;
}

function isRecipeFlow(
  flow: AnyRecord,
  key: string,
  baseFlowId: string,
  storeId: string,
) {
  const id = String(flow.id);
  const tags = Array.isArray(flow.tags) ? flow.tags : [];
  return (
    id === baseFlowId ||
    id === storeScopedRecipeId(baseFlowId, storeId) ||
    tags.includes(`recipe:${key}`)
  );
}

function remapRecipeTemplateIds<T>(steps: T, map: Map<string, string>): T {
  if (Array.isArray(steps)) {
    return steps.map((step) => remapRecipeTemplateIds(step, map)) as T;
  }
  if (steps && typeof steps === "object") {
    const out: AnyRecord = {};
    for (const [key, value] of Object.entries(steps as AnyRecord)) {
      out[key] =
        key === "template_id" && typeof value === "string"
          ? (map.get(value) ?? value)
          : remapRecipeTemplateIds(value, map);
    }
    return out as T;
  }
  return steps;
}

const tableConfigs = {
  emailCampaigns: { table: emailCampaigns, prefix: "emcamp" },
  emailDiscountCodes: { table: emailDiscountCodes, prefix: "emdisc" },
  emailEvents: { table: emailEvents, prefix: "emevt" },
  emailFlowRuns: { table: emailFlowRuns, prefix: "emrun" },
  emailFlows: { table: emailFlows, prefix: "emflow" },
  emailProductWatches: { table: emailProductWatches, prefix: "emwatch" },
  emailSubscribers: { table: emailSubscribers, prefix: "emsub" },
  emailLists: { table: emailLists, prefix: "emlist" },
  emailSegments: { table: emailSegments, prefix: "emseg" },
  emailTemplates: { table: emailTemplates, prefix: "emtpl" },
  signupForms: { table: signupForms, prefix: "form" },
} as const;

const keyAliases: Record<string, string> = {
  alert_type: "alertType",
  attempt_count: "attemptCount",
  audience_definition: "audienceDefinition",
  audience_snapshotted_at: "audienceSnapshottedAt",
  confirmed_at: "confirmedAt",
  confirmed_by: "confirmedBy",
  confirmed_recipient_count: "confirmedRecipientCount",
  attributed_order_id: "attributedOrderId",
  attributed_revenue: "attributedRevenue",
  campaign_id: "campaignId",
  campaign_revision_id: "campaignRevisionId",
  claim_expires_at: "claimExpiresAt",
  claimed_at: "claimedAt",
  completed_at: "completedAt",
  compiled_html: "compiledHtml",
  compiled_steps: "compiledSteps",
  compiled_text: "compiledText",
  created_at: "createdAt",
  created_by: "createdBy",
  current_step_index: "currentStepIndex",
  currency_code: "currencyCode",
  deleted_at: "deletedAt",
  delivered_at: "deliveredAt",
  discount_flow_id: "discountFlowId",
  discount_type: "discountType",
  discount_value: "discountValue",
  draft_revision_id: "draftRevisionId",
  draft_version_id: "draftVersionId",
  delivery_key: "deliveryKey",
  error_message: "errorMessage",
  estimated_count: "estimatedCount",
  event_id: "eventId",
  event_type: "eventType",
  editor_kind: "editorKind",
  expires_at: "expiresAt",
  failed_count: "failedCount",
  first_name: "firstName",
  flow_id: "flowId",
  flow_run_id: "flowRunId",
  flow_step_key: "flowStepKey",
  flow_version_id: "flowVersionId",
  form_id: "formId",
  frozen_at: "frozenAt",
  graph_document: "graphDocument",
  html_content: "htmlContent",
  is_active: "isActive",
  last_attempt_at: "lastAttemptAt",
  last_evaluated_at: "lastEvaluatedAt",
  last_name: "lastName",
  message_id: "messageId",
  message_kind: "messageKind",
  matched_at: "matchedAt",
  preview_text: "previewText",
  provider_event_id: "providerEventId",
  notified_at: "notifiedAt",
  order_id: "orderId",
  occurred_at: "occurredAt",
  processed_at: "processedAt",
  product_id: "productId",
  promotion_id: "promotionId",
  provider_id: "providerId",
  published_at: "publishedAt",
  published_version_id: "publishedVersionId",
  received_at: "receivedAt",
  recipient_count: "recipientCount",
  redeemed_at: "redeemedAt",
  reentry_duration: "reentryDuration",
  reentry_mode: "reentryMode",
  reentry_unit: "reentryUnit",
  reply_to: "replyTo",
  reference_price: "referencePrice",
  scheduled_at: "scheduledAt",
  schema_version: "schemaVersion",
  send_revision_id: "sendRevisionId",
  sender_email: "senderEmail",
  sender_name: "senderName",
  sent_at: "sentAt",
  sent_count: "sentCount",
  segment_id: "segmentId",
  source_event_id: "sourceEventId",
  started_at: "startedAt",
  state: "state",
  step_key: "stepKey",
  steps_snapshot: "stepsSnapshot",
  store_id: "storeId",
  subscriber_email: "subscriberEmail",
  subscriber_id: "subscriberId",
  subscriber_filter: "subscriberFilter",
  subscribed_at: "subscribedAt",
  subscription_source: "subscriptionSource",
  template_id: "templateId",
  template_version_id: "templateVersionId",
  text_content: "textContent",
  trigger_conditions: "triggerConditions",
  trigger_delay_hours: "triggerDelayHours",
  trigger_event: "triggerEvent",
  validation_report: "validationReport",
  unsubscribed_at: "unsubscribedAt",
  updated_at: "updatedAt",
  usage_limit: "usageLimit",
  variant_id: "variantId",
};

const reverseAliases = Object.fromEntries(
  Object.entries(keyAliases).map(([snake, camel]) => [camel, snake]),
);

function normalizeRecord(record: AnyRecord = {}): AnyRecord {
  return Object.fromEntries(
    Object.entries(record)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => {
        const normalizedKey = keyAliases[key] ?? key;
        return [normalizedKey, coerceValue(normalizedKey, value)];
      }),
  );
}

function coerceValue(key: string, value: unknown): unknown {
  if (value == null || typeof value !== "string") {
    return value;
  }

  if (key.endsWith("At") || key === "startedAt" || key === "completedAt") {
    return new Date(value);
  }

  return value;
}

function toPublicRecord(row: AnyRecord): AnyRecord {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      reverseAliases[key] ?? key,
      value,
    ]),
  );
}

function profileForSegment(subscriber: AnyRecord): AnyRecord {
  const properties =
    subscriber.properties && typeof subscriber.properties === "object"
      ? (subscriber.properties as AnyRecord)
      : {};
  return {
    ...subscriber,
    properties,
    tags: Array.isArray(properties.tags) ? properties.tags : [],
  };
}

function getColumn(
  table: DynamicTable,
  key: string,
): DynamicColumn | undefined {
  return table[key] as DynamicColumn | undefined;
}

function buildWhere(
  table: DynamicTable,
  filter: AnyRecord = {},
  includeDeleted = false,
) {
  const normalized = normalizeRecord(filter);
  const conditions: DynamicColumn[] = [];

  if (!includeDeleted && "deletedAt" in table && !("deletedAt" in normalized)) {
    conditions.push(isNull(table.deletedAt as DynamicColumn));
  }

  for (const [key, value] of Object.entries(normalized)) {
    if (key === "includeDeleted") {
      continue;
    }

    const column = getColumn(table, key);
    if (!column || value === undefined) {
      continue;
    }

    if (value === null) {
      conditions.push(isNull(column));
      continue;
    }

    if (Array.isArray(value)) {
      conditions.push(inArray(column, value));
      continue;
    }

    if (typeof value === "object" && !(value instanceof Date)) {
      const operatorRecord = value as Record<string, unknown>;
      if ("$gt" in operatorRecord)
        conditions.push(gt(column, coerceValue(key, operatorRecord.$gt)));
      if ("$gte" in operatorRecord)
        conditions.push(gte(column, coerceValue(key, operatorRecord.$gte)));
      if ("$lt" in operatorRecord)
        conditions.push(lt(column, coerceValue(key, operatorRecord.$lt)));
      if ("$lte" in operatorRecord)
        conditions.push(lte(column, coerceValue(key, operatorRecord.$lte)));
      if ("$ne" in operatorRecord)
        conditions.push(ne(column, coerceValue(key, operatorRecord.$ne)));
      continue;
    }

    conditions.push(eq(column, value));
  }

  return conditions.length ? and(...conditions) : undefined;
}

async function listRows(
  db: EilishMessagingDb,
  table: DynamicTable,
  filter: AnyRecord = {},
) {
  const includeDeleted = filter.includeDeleted === true;
  const where = buildWhere(table, filter, includeDeleted);
  let query = db.select().from(table).$dynamic();
  if (where) {
    query = query.where(where);
  }

  const createdAt = table.createdAt as DynamicColumn | undefined;
  if (createdAt) {
    query = query.orderBy(desc(createdAt));
  }

  return ((await query) as AnyRecord[]).map((row) => toPublicRecord(row));
}

async function retrieveRow(
  db: EilishMessagingDb,
  table: DynamicTable,
  id: string,
) {
  const rows = await listRows(db, table, { id });
  if (rows.length === 0) {
    throw new Error(`Record not found: ${id}`);
  }

  return rows[0];
}

async function createRows(
  db: EilishMessagingDb,
  table: DynamicTable,
  rows: AnyRecord[],
  prefix: string,
) {
  if (rows.length === 0) {
    return [];
  }

  const values = rows.map((row) => ({
    id: row.id ?? createId(prefix),
    ...normalizeRecord(row),
  }));

  const inserted = await db.insert(table).values(values).returning();
  return (inserted as AnyRecord[]).map((row) => toPublicRecord(row));
}

async function updateRows<T extends RowInput>(
  db: EilishMessagingDb,
  table: DynamicTable,
  input: T,
): Promise<UpdateRowsResult<T>> {
  const rows = Array.isArray(input) ? input : [input];
  const updated = [];

  for (const row of rows) {
    if (!row.id || typeof row.id !== "string") {
      throw new Error("id is required for update");
    }

    const values = normalizeRecord(row);
    delete values.id;
    values.updatedAt = new Date();

    const result = await db
      .update(table)
      .set(values)
      .where(eq(table.id as DynamicColumn, row.id))
      .returning();

    if (result[0]) {
      updated.push(toPublicRecord(result[0] as AnyRecord));
    }
  }

  return (Array.isArray(input) ? updated : updated[0]) as UpdateRowsResult<T>;
}

async function deleteRows(
  db: EilishMessagingDb,
  table: DynamicTable,
  ids: string | string[],
) {
  const normalizedIds = Array.isArray(ids) ? ids : [ids];
  if (normalizedIds.length === 0) {
    return;
  }

  await db
    .update(table)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(inArray(table.id as DynamicColumn, normalizedIds));
}

export class MessagingService {
  constructor(private readonly db: EilishMessagingDb = getDb()) {}

  private async withVersionLock<T>(
    scope: string,
    operation: (db: EilishMessagingDb) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction(async (transaction) => {
      const db = transaction as unknown as EilishMessagingDb;
      await db.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`messaging-version:${scope}`}))`,
      );
      return operation(db);
    });
  }

  async listEmailTemplates(filter: AnyRecord = {}) {
    const templates = await listRows(
      this.db,
      tableConfigs.emailTemplates.table,
      filter,
    );
    return Promise.all(
      templates.map((template) =>
        this.enrichEmailTemplateWithDraftVersion(template),
      ),
    );
  }

  async retrieveEmailTemplate(id: string) {
    const template = await retrieveRow(
      this.db,
      tableConfigs.emailTemplates.table,
      id,
    );
    return this.enrichEmailTemplateWithDraftVersion(template);
  }

  private async enrichEmailTemplateWithDraftVersion(template: AnyRecord) {
    if (typeof template.draft_version_id !== "string") {
      return template;
    }
    const version = await this.retrieveEmailTemplateVersion(
      template.draft_version_id,
    );
    return {
      ...template,
      document: version.document,
      editor_kind: version.editor_kind,
      version: version.version,
    };
  }

  async listEmailTemplateVersions(templateId: string) {
    const rows = await this.db
      .select()
      .from(emailTemplateVersions)
      .where(eq(emailTemplateVersions.templateId, templateId))
      .orderBy(desc(emailTemplateVersions.version));
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async retrieveEmailTemplateVersion(id: string) {
    const [row] = await this.db
      .select()
      .from(emailTemplateVersions)
      .where(eq(emailTemplateVersions.id, id))
      .limit(1);
    if (!row) {
      throw new Error(`Template version not found: ${id}`);
    }
    return toPublicRecord(row as AnyRecord);
  }

  async publishEmailTemplateVersion(templateId: string, versionId?: string) {
    const template = await this.retrieveEmailTemplate(templateId);
    const targetId =
      versionId ??
      (typeof template.draft_version_id === "string"
        ? template.draft_version_id
        : null);
    if (!targetId) {
      throw new Error(`Template ${templateId} has no draft version`);
    }
    const version = await this.retrieveEmailTemplateVersion(targetId);
    if (String(version.template_id) !== templateId) {
      throw new Error(
        `Template version ${targetId} does not belong to ${templateId}`,
      );
    }
    const publishedAt = new Date();
    await this.db
      .update(emailTemplateVersions)
      .set({ publishedAt })
      .where(eq(emailTemplateVersions.id, targetId));
    await this.db
      .update(emailTemplates)
      .set({
        htmlContent: String(version.compiled_html),
        previewText:
          typeof version.preview_text === "string"
            ? version.preview_text
            : null,
        publishedVersionId: targetId,
        subject: String(version.subject),
        textContent:
          typeof version.compiled_text === "string"
            ? version.compiled_text
            : null,
        updatedAt: publishedAt,
        variables: version.variables ?? null,
      })
      .where(eq(emailTemplates.id, templateId));
    return this.retrieveEmailTemplateVersion(targetId);
  }

  async resolveEmailTemplateForDelivery(
    templateId: string,
    templateVersionId?: string | null,
  ) {
    const template = await this.retrieveEmailTemplate(templateId);
    const versionId =
      templateVersionId ??
      (typeof template.published_version_id === "string"
        ? template.published_version_id
        : typeof template.draft_version_id === "string"
          ? template.draft_version_id
          : null);
    if (!versionId) {
      return template;
    }

    const version = await this.retrieveEmailTemplateVersion(versionId);
    if (String(version.template_id) !== templateId) {
      throw new Error(
        `Template version ${versionId} does not belong to ${templateId}`,
      );
    }
    return {
      ...template,
      html_content: version.compiled_html,
      preview_text: version.preview_text,
      subject: version.subject,
      template_version_id: version.id,
      text_content: version.compiled_text,
      variables: version.variables,
    };
  }

  private async snapshotEmailTemplateVersion(
    templateId: string,
    options: {
      createdBy?: string | null;
      document?: unknown;
      editorKind?: string;
      publish?: boolean;
    } = {},
  ) {
    return this.withVersionLock(`template:${templateId}`, async (db) => {
      const template = await retrieveRow(db, emailTemplates, templateId);
      const [latest] = await db
        .select({
          version: sql<number>`coalesce(max(${emailTemplateVersions.version}), 0)::int`,
        })
        .from(emailTemplateVersions)
        .where(eq(emailTemplateVersions.templateId, templateId));
      const id = createId("emtv");
      const publishedAt = options.publish ? new Date() : null;
      const [version] = await db
        .insert(emailTemplateVersions)
        .values({
          compiledHtml: String(template.html_content),
          compiledText:
            typeof template.text_content === "string"
              ? template.text_content
              : null,
          createdBy: options.createdBy ?? null,
          document: options.document ?? null,
          editorKind: options.editorKind ?? "legacy_html",
          id,
          previewText:
            typeof template.preview_text === "string"
              ? template.preview_text
              : null,
          publishedAt,
          subject: String(template.subject),
          templateId,
          variables: template.variables ?? null,
          version: Number(latest?.version ?? 0) + 1,
        })
        .returning();

      await db
        .update(emailTemplates)
        .set({
          draftVersionId: id,
          ...(publishedAt ? { publishedVersionId: id } : {}),
          updatedAt: new Date(),
        })
        .where(eq(emailTemplates.id, templateId));

      return toPublicRecord(version as AnyRecord);
    });
  }

  async createEmailTemplates(rows: AnyRecord[]) {
    const sanitized = rows.map(
      ({ document, editor_kind: editorKind, _publish: _publish, ...row }) => {
        const storeId = requireMessagingStoreId(row, "email template");
        const withStore = { ...row, store_id: storeId };
        if (editorKind === "visual_v1") {
          const compiled = compileEmailDocument(document);
          return {
            ...withStore,
            html_content: compiled.html,
            text_content: compiled.text,
          };
        }
        return withStore;
      },
    );
    const created = await createRows(
      this.db,
      tableConfigs.emailTemplates.table,
      sanitized,
      tableConfigs.emailTemplates.prefix,
    );
    for (let index = 0; index < created.length; index++) {
      await this.snapshotEmailTemplateVersion(String(created[index].id), {
        document: rows[index]?.document,
        editorKind:
          typeof rows[index]?.editor_kind === "string"
            ? String(rows[index]?.editor_kind)
            : "legacy_html",
        publish: rows[index]?._publish === true,
      });
    }
    return Promise.all(
      created.map((row) => this.retrieveEmailTemplate(String(row.id))),
    );
  }

  async updateEmailTemplates<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    const rows = Array.isArray(input) ? input : [input];
    const sanitized = rows.map(
      ({ document, editor_kind: editorKind, _publish: _publish, ...row }) => {
        if (editorKind === "visual_v1") {
          const compiled = compileEmailDocument(document);
          return {
            ...row,
            html_content: compiled.html,
            text_content: compiled.text,
          };
        }
        return row;
      },
    );
    await updateRows(
      this.db,
      tableConfigs.emailTemplates.table,
      Array.isArray(input) ? sanitized : sanitized[0],
    );
    for (const row of rows) {
      await this.snapshotEmailTemplateVersion(String(row.id), {
        document: row.document,
        editorKind:
          typeof row.editor_kind === "string"
            ? String(row.editor_kind)
            : "legacy_html",
        publish: row._publish === true,
      });
    }
    if (Array.isArray(input)) {
      return (await Promise.all(
        rows.map((row) => this.retrieveEmailTemplate(String(row.id))),
      )) as UpdateRowsResult<T>;
    }
    return (await this.retrieveEmailTemplate(
      String(rows[0].id),
    )) as UpdateRowsResult<T>;
  }

  deleteEmailTemplates(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailTemplates.table, ids);
  }

  async listEmailFlows(filter: AnyRecord = {}) {
    const flows = await listRows(
      this.db,
      tableConfigs.emailFlows.table,
      filter,
    );
    return Promise.all(
      flows.map((flow) => this.enrichEmailFlowWithDraftVersion(flow)),
    );
  }

  async retrieveEmailFlow(id: string) {
    const flow = await retrieveRow(this.db, tableConfigs.emailFlows.table, id);
    return this.enrichEmailFlowWithDraftVersion(flow);
  }

  private async enrichEmailFlowWithDraftVersion(flow: AnyRecord) {
    if (typeof flow.draft_version_id !== "string") {
      return flow;
    }
    const version = await this.retrieveEmailFlowVersion(flow.draft_version_id);
    return {
      ...flow,
      graph_document: version.graph_document,
      validation_report: version.validation_report,
      version: version.version,
    };
  }

  async listEmailFlowVersions(flowId: string) {
    const rows = await this.db
      .select()
      .from(emailFlowVersions)
      .where(eq(emailFlowVersions.flowId, flowId))
      .orderBy(desc(emailFlowVersions.version));
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async retrieveEmailFlowVersion(id: string) {
    const [row] = await this.db
      .select()
      .from(emailFlowVersions)
      .where(eq(emailFlowVersions.id, id))
      .limit(1);
    if (!row) {
      throw new Error(`Flow version not found: ${id}`);
    }
    return toPublicRecord(row as AnyRecord);
  }

  async publishEmailFlowVersion(flowId: string, versionId?: string) {
    const flow = await this.retrieveEmailFlow(flowId);
    const targetId =
      versionId ??
      (typeof flow.draft_version_id === "string"
        ? flow.draft_version_id
        : null);
    if (!targetId) {
      throw new Error(`Flow ${flowId} has no draft version`);
    }
    const version = await this.retrieveEmailFlowVersion(targetId);
    if (String(version.flow_id) !== flowId) {
      throw new Error(`Flow version ${targetId} does not belong to ${flowId}`);
    }
    const report = version.validation_report as AnyRecord | null;
    if (report?.valid !== true) {
      throw new Error("Flow version is not valid and cannot be published");
    }
    const publishedAt = new Date();
    await this.db
      .update(emailFlowVersions)
      .set({ publishedAt })
      .where(eq(emailFlowVersions.id, targetId));
    await this.db
      .update(emailFlows)
      .set({
        publishedVersionId: targetId,
        status: "active",
        steps: version.compiled_steps,
        updatedAt: publishedAt,
      })
      .where(eq(emailFlows.id, flowId));
    return this.retrieveEmailFlowVersion(targetId);
  }

  async getFlowExecutionSnapshot(flowId: string) {
    const flow = await this.retrieveEmailFlow(flowId);
    const versionId =
      typeof flow.published_version_id === "string"
        ? flow.published_version_id
        : typeof flow.draft_version_id === "string"
          ? flow.draft_version_id
          : null;
    if (!versionId) {
      return { flow, flowVersionId: null, steps: flow.steps as unknown[] };
    }
    const version = await this.retrieveEmailFlowVersion(versionId);
    return {
      flow,
      flowVersionId: String(version.id),
      steps: version.compiled_steps as unknown[],
    };
  }

  private async snapshotEmailFlowVersion(
    flowId: string,
    options: {
      createdBy?: string | null;
      graphDocument?: unknown;
      publish?: boolean;
    } = {},
  ) {
    return this.withVersionLock(`flow:${flowId}`, async (db) => {
      const flow = await retrieveRow(db, emailFlows, flowId);
      const [latest] = await db
        .select({
          version: sql<number>`coalesce(max(${emailFlowVersions.version}), 0)::int`,
        })
        .from(emailFlowVersions)
        .where(eq(emailFlowVersions.flowId, flowId));
      const id = createId("emfv");
      const steps = Array.isArray(flow.steps) ? flow.steps : [];
      const publishedAt = options.publish ? new Date() : null;
      const graphDocument = options.graphDocument ?? {
        schema_version: 1,
        steps,
        trigger_conditions: flow.trigger_conditions ?? [],
        trigger_event: flow.trigger_event,
      };
      const validationReport = validateFlowSteps(steps);
      const [version] = await db
        .insert(emailFlowVersions)
        .values({
          compiledSteps: steps,
          createdBy: options.createdBy ?? null,
          flowId,
          graphDocument,
          id,
          publishedAt,
          validationReport,
          version: Number(latest?.version ?? 0) + 1,
        })
        .returning();
      await db
        .update(emailFlows)
        .set({
          draftVersionId: id,
          ...(publishedAt ? { publishedVersionId: id } : {}),
          updatedAt: new Date(),
        })
        .where(eq(emailFlows.id, flowId));
      return toPublicRecord(version as AnyRecord);
    });
  }

  async createEmailFlows(rows: AnyRecord[]) {
    const sanitized = rows.map(({ graph_document: _graphDocument, ...row }) => {
      const storeId = requireMessagingStoreId(row, "email flow");
      return { ...row, store_id: storeId };
    });
    const created = await createRows(
      this.db,
      tableConfigs.emailFlows.table,
      sanitized,
      tableConfigs.emailFlows.prefix,
    );
    for (let index = 0; index < created.length; index++) {
      await this.snapshotEmailFlowVersion(String(created[index].id), {
        graphDocument: rows[index]?.graph_document,
        publish: created[index].status === "active",
      });
    }
    return Promise.all(
      created.map((row) => this.retrieveEmailFlow(String(row.id))),
    );
  }

  async updateEmailFlows<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    const rows = Array.isArray(input) ? input : [input];
    const sanitized = rows.map(
      ({ graph_document: _graphDocument, _publish: _publish, ...row }) => row,
    );
    await updateRows(
      this.db,
      tableConfigs.emailFlows.table,
      Array.isArray(input) ? sanitized : sanitized[0],
    );
    for (const row of rows) {
      await this.snapshotEmailFlowVersion(String(row.id), {
        graphDocument: row.graph_document,
        publish: row._publish === true,
      });
    }
    if (Array.isArray(input)) {
      return (await Promise.all(
        rows.map((row) => this.retrieveEmailFlow(String(row.id))),
      )) as UpdateRowsResult<T>;
    }
    return (await this.retrieveEmailFlow(
      String(rows[0].id),
    )) as UpdateRowsResult<T>;
  }

  deleteEmailFlows(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailFlows.table, ids);
  }

  async getStandardFlowRecipeCatalogue() {
    const [flows, templates] = await Promise.all([
      this.listEmailFlows(),
      this.listEmailTemplates(),
    ]);
    const flowIds = new Set(flows.map((flow) => String(flow.id)));
    const templateIds = new Set(
      templates.map((template) => String(template.id)),
    );

    return selectStandardFlowRecipes().map((recipe) => ({
      description: recipe.description,
      flow_id: recipe.flowId,
      flow_installed: flowIds.has(recipe.flowId),
      key: recipe.key,
      message_kind: recipe.messageKind,
      name: recipe.name,
      template_id: recipe.templates[0]?.id,
      template_ids: recipe.templates.map((template) => template.id),
      template_installed: recipe.templates.every((template) =>
        templateIds.has(template.id),
      ),
      trigger_event: recipe.triggerEvent,
    }));
  }

  async installStandardFlowDrafts(
    recipeKeys?: readonly string[],
    storeId?: string,
  ) {
    // Bootstrap installs for one store only (default: primary) — never cross-write.
    // Recipe IDs are globally unique today, so existence checks stay unscoped.
    const scopedStoreId = storeId ?? (await primaryStoreId());
    const recipes = selectStandardFlowRecipes(recipeKeys);
    const [flows, templates] = await Promise.all([
      this.listEmailFlows(),
      this.listEmailTemplates(),
    ]);
    const flowIds = new Set(flows.map((flow) => String(flow.id)));
    const flowsById = new Map(flows.map((flow) => [String(flow.id), flow]));
    const templateIds = new Set(
      templates.map((template) => String(template.id)),
    );
    const createdFlowIds: string[] = [];
    const createdTemplateIds: string[] = [];
    const existingFlowIds: string[] = [];
    const existingTemplateIds: string[] = [];
    const retiredFlowIds: string[] = [];
    const updatedFlowIds: string[] = [];

    if (recipes.some((recipe) => recipe.key === "post-delivery-follow-up")) {
      for (const legacyFlowId of [
        "flow_post_purchase_3_days_v1",
        "flow_post_purchase_7_days_v1",
        "flow_medusa_post_purchase_3_days_v2",
        "flow_medusa_post_purchase_7_days_v2",
      ]) {
        const legacyFlow = flowsById.get(legacyFlowId);
        if (legacyFlow?.status !== "draft") continue;
        await this.deleteEmailFlows(legacyFlowId);
        flowIds.delete(legacyFlowId);
        retiredFlowIds.push(legacyFlowId);
      }
    }
    if (recipes.some((recipe) => recipe.key === "win-back-30-days")) {
      const legacyWinBack = flowsById.get("flow_win_back_30_days_v1");
      if (legacyWinBack?.status === "draft") {
        await this.deleteEmailFlows("flow_win_back_30_days_v1");
        flowIds.delete("flow_win_back_30_days_v1");
        retiredFlowIds.push("flow_win_back_30_days_v1");
      }
    }

    for (const recipe of recipes) {
      for (const template of recipe.templates) {
        if (templateIds.has(template.id)) {
          existingTemplateIds.push(template.id);
          continue;
        }
        await this.createEmailTemplates([
          {
            category: template.category,
            html_content: template.htmlContent,
            id: template.id,
            is_active: false,
            name: template.name,
            preview_text: template.previewText,
            store_id: scopedStoreId,
            subject: template.subject,
            text_content: template.textContent,
            variables: template.variables,
          },
        ]);
        templateIds.add(template.id);
        createdTemplateIds.push(template.id);
      }

      if (flowIds.has(recipe.flowId)) {
        existingFlowIds.push(recipe.flowId);
        const existing = flowsById.get(recipe.flowId);
        if (existing?.status === "draft") {
          const safeSteps = applyStandardEmailStepSafety(
            existing.steps,
            recipe.steps,
          );
          const reentryDuration =
            recipe.reentry.mode === "after_duration"
              ? recipe.reentry.duration
              : null;
          const reentryUnit =
            recipe.reentry.mode === "after_duration"
              ? recipe.reentry.unit
              : null;
          const policyChanged =
            existing.message_kind !== recipe.messageKind ||
            existing.trigger_event !== recipe.triggerEvent ||
            existing.reentry_mode !== recipe.reentry.mode ||
            Number(existing.reentry_duration ?? 0) !==
              Number(reentryDuration ?? 0) ||
            (existing.reentry_unit ?? null) !== reentryUnit;
          if (safeSteps.changed || policyChanged) {
            await this.updateEmailFlows({
              id: recipe.flowId,
              message_kind: recipe.messageKind,
              reentry_duration: reentryDuration,
              reentry_mode: recipe.reentry.mode,
              reentry_unit: reentryUnit,
              steps: safeSteps.steps,
              trigger_event: recipe.triggerEvent,
            });
            updatedFlowIds.push(recipe.flowId);
          }
        }
        continue;
      }

      await this.createEmailFlows([
        {
          description: recipe.description,
          id: recipe.flowId,
          message_kind: recipe.messageKind,
          name: recipe.name,
          reentry_duration:
            recipe.reentry.mode === "after_duration"
              ? recipe.reentry.duration
              : null,
          reentry_mode: recipe.reentry.mode,
          reentry_unit:
            recipe.reentry.mode === "after_duration"
              ? recipe.reentry.unit
              : null,
          status: "draft",
          store_id: scopedStoreId,
          steps: recipe.steps,
          tags: recipe.tags,
          trigger_conditions: [],
          trigger_delay_hours: 0,
          trigger_event: recipe.triggerEvent,
        },
      ]);
      flowIds.add(recipe.flowId);
      createdFlowIds.push(recipe.flowId);
    }

    return {
      created_flow_ids: createdFlowIds,
      created_template_ids: createdTemplateIds,
      existing_flow_ids: existingFlowIds,
      existing_template_ids: existingTemplateIds,
      retired_flow_ids: retiredFlowIds,
      updated_flow_ids: updatedFlowIds,
    };
  }

  /**
   * Per-store recipe catalogue: "installed" means installed in THIS store
   * (original global id, store-scoped id, or a flow tagged recipe:<key>).
   */
  async getStoreFlowRecipeCatalogue(storeId: string) {
    const scopedStoreId = requireMessagingStoreId(
      { storeId },
      "flow recipe catalogue",
    );
    const flows = (await this.listEmailFlows()).filter(
      (flow) => flow.store_id === scopedStoreId,
    );
    return selectStandardFlowRecipes().map((recipe) => {
      const installed = flows.find((flow) =>
        isRecipeFlow(flow, recipe.key, recipe.flowId, scopedStoreId),
      );
      return {
        description: recipe.description,
        flow_id: installed ? String(installed.id) : null,
        flow_installed: Boolean(installed),
        flow_status: installed ? String(installed.status ?? "") : null,
        key: recipe.key,
        message_kind: recipe.messageKind,
        name: recipe.name,
        step_count: recipe.steps.length,
        tags: recipe.tags,
        template_count: recipe.templates.length,
        trigger_event: recipe.triggerEvent,
      };
    });
  }

  /**
   * Install recipes into ONE store. Create-only: never updates, retires or
   * deletes an existing flow or template, in this store or any other. Flows
   * are created as drafts with every email step disabled. Ids are scoped to
   * the store so every store can install the same recipe.
   */
  async installFlowRecipesForStore(
    storeId: string,
    recipeKeys?: readonly string[],
  ) {
    const scopedStoreId = requireMessagingStoreId(
      { storeId },
      "flow recipe install",
    );
    await requireStoreId(scopedStoreId);
    const recipes = selectStandardFlowRecipes(recipeKeys);
    const [flows, templates] = await Promise.all([
      this.listEmailFlows(),
      this.listEmailTemplates(),
    ]);
    const allFlowIds = new Set(flows.map((flow) => String(flow.id)));
    const allTemplateIds = new Set(
      templates.map((template) => String(template.id)),
    );
    const storeFlows = flows.filter((flow) => flow.store_id === scopedStoreId);
    const storeTemplateIds = new Set(
      templates
        .filter((template) => template.store_id === scopedStoreId)
        .map((template) => String(template.id)),
    );
    const created_flow_ids: string[] = [];
    const created_template_ids: string[] = [];
    const existing_flow_ids: string[] = [];

    for (const recipe of recipes) {
      const existing = storeFlows.find((flow) =>
        isRecipeFlow(flow, recipe.key, recipe.flowId, scopedStoreId),
      );
      if (existing) {
        existing_flow_ids.push(String(existing.id));
        continue;
      }

      const templateIdMap = new Map<string, string>();
      for (const template of recipe.templates) {
        const scopedId = storeScopedRecipeId(template.id, scopedStoreId);
        // Reuse this store's own copy if it already has one.
        const reuse = [template.id, scopedId].find((id) =>
          storeTemplateIds.has(id),
        );
        if (reuse) {
          templateIdMap.set(template.id, reuse);
          continue;
        }
        if (allTemplateIds.has(scopedId)) {
          throw new Error(
            `Template id ${scopedId} already belongs to another store`,
          );
        }
        await this.createEmailTemplates([
          {
            category: template.category,
            html_content: template.htmlContent,
            id: scopedId,
            is_active: false,
            name: template.name,
            preview_text: template.previewText,
            store_id: scopedStoreId,
            subject: template.subject,
            text_content: template.textContent,
            variables: template.variables,
          },
        ]);
        allTemplateIds.add(scopedId);
        storeTemplateIds.add(scopedId);
        templateIdMap.set(template.id, scopedId);
        created_template_ids.push(scopedId);
      }

      const flowId = storeScopedRecipeId(recipe.flowId, scopedStoreId);
      if (allFlowIds.has(flowId)) {
        throw new Error(`Flow id ${flowId} already belongs to another store`);
      }
      await this.createEmailFlows([
        {
          description: recipe.description,
          id: flowId,
          message_kind: recipe.messageKind,
          name: recipe.name,
          reentry_duration:
            recipe.reentry.mode === "after_duration"
              ? recipe.reentry.duration
              : null,
          reentry_mode: recipe.reentry.mode,
          reentry_unit:
            recipe.reentry.mode === "after_duration"
              ? recipe.reentry.unit
              : null,
          status: "draft",
          store_id: scopedStoreId,
          steps: remapRecipeTemplateIds(recipe.steps, templateIdMap),
          tags: [...new Set([...recipe.tags, `recipe:${recipe.key}`])],
          trigger_conditions: [],
          trigger_delay_hours: 0,
          trigger_event: recipe.triggerEvent,
        },
      ]);
      allFlowIds.add(flowId);
      created_flow_ids.push(flowId);
    }

    return {
      created_flow_ids,
      created_template_ids,
      existing_flow_ids,
      store_id: scopedStoreId,
    };
  }

  listEmailFlowRuns(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailFlowRuns.table, filter);
  }

  retrieveEmailFlowRun(id: string) {
    return retrieveRow(this.db, tableConfigs.emailFlowRuns.table, id);
  }

  createEmailFlowRuns(rows: AnyRecord[]) {
    return createRows(
      this.db,
      tableConfigs.emailFlowRuns.table,
      rows,
      tableConfigs.emailFlowRuns.prefix,
    );
  }

  async createFlowRunSnapshot(input: {
    context: AnyRecord;
    flowId: string;
    flowVersionId?: string | null;
    sourceEventId?: string;
    stepsSnapshot: unknown[];
    storeId: string;
    subscriberEmail: string;
  }) {
    const storeId = requireMessagingStoreId(
      { storeId: input.storeId },
      "email flow run",
    );
    const id = createId("emrun");
    const normalizedEmail = normalizeEmail(input.subscriberEmail);
    const inserted = await this.db
      .insert(emailFlowRuns)
      .values({
        context: input.context,
        currentStepIndex: 0,
        flowId: input.flowId,
        flowVersionId: input.flowVersionId ?? null,
        id,
        sourceEventId: input.sourceEventId ?? null,
        startedAt: new Date(),
        status: "running",
        stepsSnapshot: input.stepsSnapshot,
        storeId,
        subscriberEmail: normalizedEmail,
      })
      .onConflictDoNothing()
      .returning();

    if (inserted[0]) {
      return { created: true, run: toPublicRecord(inserted[0] as AnyRecord) };
    }

    if (!input.sourceEventId) {
      throw new Error("Could not create flow run");
    }

    const [existing] = await this.db
      .select()
      .from(emailFlowRuns)
      .where(
        and(
          eq(emailFlowRuns.flowId, input.flowId),
          eq(emailFlowRuns.subscriberEmail, normalizedEmail),
          eq(emailFlowRuns.sourceEventId, input.sourceEventId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new Error("Could not retrieve duplicate flow run");
    }

    return { created: false, run: toPublicRecord(existing as AnyRecord) };
  }

  updateEmailFlowRuns<T extends RowInput>(input: T) {
    return updateRows(this.db, tableConfigs.emailFlowRuns.table, input);
  }

  deleteEmailFlowRuns(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailFlowRuns.table, ids);
  }

  listEmailSubscribers(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailSubscribers.table, filter);
  }

  async listEmailSubscribersPage(
    options: {
      limit?: number;
      offset?: number;
      q?: string;
      store_id?: string;
      subscribed?: boolean;
    } = {},
  ) {
    const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 200);
    const offset = Math.max(Number(options.offset) || 0, 0);
    const q = String(options.q || "")
      .trim()
      .toLowerCase();
    const conditions = [isNull(emailSubscribers.deletedAt)];
    if (options.store_id) {
      conditions.push(eq(emailSubscribers.storeId, options.store_id));
    }
    if (typeof options.subscribed === "boolean") {
      conditions.push(eq(emailSubscribers.subscribed, options.subscribed));
    }
    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          sql`lower(${emailSubscribers.email}) like ${pattern}`,
          sql`lower(coalesce(${emailSubscribers.firstName}, '')) like ${pattern}`,
          sql`lower(coalesce(${emailSubscribers.lastName}, '')) like ${pattern}`,
          sql`lower(coalesce(${emailSubscribers.subscriptionSource}, '')) like ${pattern}`,
        )!,
      );
    }
    const where = and(...conditions);
    const [totalRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(emailSubscribers)
      .where(where);
    const rows = await this.db
      .select()
      .from(emailSubscribers)
      .where(where)
      .orderBy(desc(emailSubscribers.createdAt))
      .limit(limit)
      .offset(offset);
    return {
      email_subscribers: (rows as AnyRecord[]).map((row) =>
        toPublicRecord(row),
      ),
      limit,
      offset,
      total: totalRow?.count ?? 0,
    };
  }

  retrieveEmailSubscriber(id: string) {
    return retrieveRow(this.db, tableConfigs.emailSubscribers.table, id);
  }

  async createEmailSubscribers(rows: AnyRecord[]) {
    const sanitized = rows.map(({ _consent_source: _source, ...row }) => {
      const storeId = requireMessagingStoreId(row, "email subscriber");
      return { ...row, store_id: storeId };
    });
    const created = await createRows(
      this.db,
      tableConfigs.emailSubscribers.table,
      sanitized,
      tableConfigs.emailSubscribers.prefix,
    );
    for (let index = 0; index < created.length; index++) {
      const subscriber = created[index];
      await this.recordConsentEvent({
        action: subscriber.subscribed === false ? "unsubscribed" : "subscribed",
        email: String(subscriber.email),
        source:
          typeof rows[index]?._consent_source === "string"
            ? String(rows[index]?._consent_source)
            : typeof subscriber.subscription_source === "string"
              ? subscriber.subscription_source
              : "admin",
        store_id: String(subscriber.store_id),
      });
    }
    return created;
  }

  async updateEmailSubscribers<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    const rows = Array.isArray(input) ? input : [input];
    const before = await Promise.all(
      rows.map((row) => this.retrieveEmailSubscriber(String(row.id))),
    );
    const sanitized = rows.map(({ _consent_source: _source, ...row }) => row);
    await updateRows(
      this.db,
      tableConfigs.emailSubscribers.table,
      Array.isArray(input) ? sanitized : sanitized[0],
    );
    const after = await Promise.all(
      rows.map((row) => this.retrieveEmailSubscriber(String(row.id))),
    );
    for (let index = 0; index < rows.length; index++) {
      if (before[index].subscribed !== after[index].subscribed) {
        await this.recordConsentEvent({
          action:
            after[index].subscribed === true ? "subscribed" : "unsubscribed",
          email: String(after[index].email),
          source:
            typeof rows[index]._consent_source === "string"
              ? String(rows[index]._consent_source)
              : "admin",
          store_id: String(after[index].store_id),
        });
      }
    }
    return (Array.isArray(input) ? after : after[0]) as UpdateRowsResult<T>;
  }

  async deleteEmailSubscribers(ids: string | string[]) {
    const normalizedIds = Array.isArray(ids) ? ids : [ids];
    if (normalizedIds.length === 0) return;

    await this.db.transaction(async (transaction) => {
      const db = transaction as unknown as EilishMessagingDb;
      const subscribers = await db
        .select({ email: emailSubscribers.email })
        .from(emailSubscribers)
        .where(
          and(
            inArray(emailSubscribers.id, normalizedIds),
            isNull(emailSubscribers.deletedAt),
          ),
        );
      const emails = [
        ...new Set(subscribers.map(({ email }) => normalizeEmail(email))),
      ];
      const deletedAt = new Date();

      await db
        .update(emailSubscribers)
        .set({ deletedAt, updatedAt: deletedAt })
        .where(
          and(
            inArray(emailSubscribers.id, normalizedIds),
            isNull(emailSubscribers.deletedAt),
          ),
        );

      if (emails.length > 0) {
        await db
          .update(emailFlowRuns)
          .set({ deletedAt, updatedAt: deletedAt })
          .where(
            and(
              inArray(emailFlowRuns.subscriberEmail, emails),
              isNull(emailFlowRuns.deletedAt),
            ),
          );
      }
    });
  }

  listEmailSegments(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailSegments.table, filter);
  }

  retrieveEmailSegment(id: string) {
    return retrieveRow(this.db, tableConfigs.emailSegments.table, id);
  }

  async createEmailSegments(rows: AnyRecord[]) {
    const scoped = rows.map((row) => {
      const storeId = requireMessagingStoreId(row, "email segment");
      return { ...row, store_id: storeId };
    });
    const created = await createRows(
      this.db,
      tableConfigs.emailSegments.table,
      scoped,
      tableConfigs.emailSegments.prefix,
    );
    for (const segment of created) {
      await this.refreshEmailSegmentMembers(String(segment.id));
    }
    return Promise.all(
      created.map((segment) => this.retrieveEmailSegment(String(segment.id))),
    );
  }

  async updateEmailSegments<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    const rows = Array.isArray(input) ? input : [input];
    await updateRows(this.db, tableConfigs.emailSegments.table, input);
    for (const segment of rows) {
      await this.refreshEmailSegmentMembers(String(segment.id));
    }
    if (Array.isArray(input)) {
      return (await Promise.all(
        rows.map((segment) => this.retrieveEmailSegment(String(segment.id))),
      )) as UpdateRowsResult<T>;
    }
    return (await this.retrieveEmailSegment(
      String(rows[0].id),
    )) as UpdateRowsResult<T>;
  }

  deleteEmailSegments(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailSegments.table, ids);
  }

  async previewEmailSegment(rules: SegmentRuleGroup, storeId?: string) {
    const subscribers = await this.listEmailSubscribers({
      subscribed: true,
      ...(storeId ? { store_id: storeId } : {}),
    });
    const matches = subscribers.filter((subscriber) =>
      evaluateSegmentRules(rules, profileForSegment(subscriber)),
    );
    return {
      count: matches.length,
      sample: matches.slice(0, 10).map((subscriber) => ({
        email: subscriber.email,
        first_name: subscriber.first_name,
        id: subscriber.id,
        last_name: subscriber.last_name,
      })),
    };
  }

  async refreshEmailSegmentMembers(segmentId: string) {
    const segment = await this.retrieveEmailSegment(segmentId);
    const storeId =
      typeof segment.store_id === "string" ? segment.store_id : undefined;
    const preview = await this.previewEmailSegment(
      segment.rules as SegmentRuleGroup,
      storeId,
    );
    const subscribers = await this.listEmailSubscribers({
      subscribed: true,
      ...(storeId ? { store_id: storeId } : {}),
    });
    const matches = subscribers.filter((subscriber) =>
      evaluateSegmentRules(
        segment.rules as SegmentRuleGroup,
        profileForSegment(subscriber),
      ),
    );
    const evaluatedAt = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .delete(emailSegmentMembers)
        .where(eq(emailSegmentMembers.segmentId, segmentId));
      if (matches.length > 0) {
        await tx.insert(emailSegmentMembers).values(
          matches.map((subscriber) => ({
            email: normalizeEmail(String(subscriber.email)),
            matchedAt: evaluatedAt,
            segmentId,
            subscriberId: String(subscriber.id),
          })),
        );
      }
      await tx
        .update(emailSegments)
        .set({
          estimatedCount: preview.count,
          lastEvaluatedAt: evaluatedAt,
          updatedAt: evaluatedAt,
        })
        .where(eq(emailSegments.id, segmentId));
    });
    return preview;
  }

  async recordConsentEvent(input: {
    action: "subscribed" | "unsubscribed";
    email: string;
    metadata?: AnyRecord | null;
    occurredAt?: Date;
    source: string;
    store_id?: string;
    storeId?: string;
    topic?: string;
  }) {
    const storeId = requireMessagingStoreId(
      {
        store_id: input.store_id,
        storeId: input.storeId,
      },
      "consent event",
    );
    const [event] = await this.db
      .insert(emailConsentEvents)
      .values({
        action: input.action,
        email: normalizeEmail(input.email),
        metadata: input.metadata ?? null,
        occurredAt: input.occurredAt ?? new Date(),
        source: input.source,
        storeId,
        topic: input.topic ?? "marketing",
      })
      .returning();
    return toPublicRecord(event as AnyRecord);
  }

  async listConsentEvents(email: string, storeId?: string) {
    const conditions = [
      eq(emailConsentEvents.email, normalizeEmail(email)),
      ...(storeId ? [eq(emailConsentEvents.storeId, storeId)] : []),
    ];
    const rows = await this.db
      .select()
      .from(emailConsentEvents)
      .where(and(...conditions))
      .orderBy(desc(emailConsentEvents.occurredAt));
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async getSubscriberTimeline(subscriberId: string) {
    const subscriber = await this.retrieveEmailSubscriber(subscriberId);
    const email = normalizeEmail(String(subscriber.email));
    const storeId =
      typeof subscriber.store_id === "string" ? subscriber.store_id : undefined;
    const shopDomain = storeId
      ? ((await storeRow(storeId)).shop_domain ?? null)
      : null;
    const [events, flowRuns, suppressions, consent, orders] = await Promise.all(
      [
        this.listEmailEvents({
          subscriber_email: email,
          ...(storeId ? { store_id: storeId } : {}),
        }),
        this.listEmailFlowRuns({ subscriber_email: email }),
        this.listMessageSuppressions({
          email,
          ...(storeId ? { store_id: storeId } : {}),
        }),
        this.listConsentEvents(email, storeId),
        this.db.execute<{
          amount: string | null;
          created_at: string | null;
          currency: string | null;
          order_id: string;
          order_name: string | null;
        }>(sql`
          select
            external_id as order_id,
            payload->>'name' as order_name,
            payload->>'createdAt' as created_at,
            payload->'currentTotalPriceSet'->'shopMoney'->>'amount' as amount,
            payload->'currentTotalPriceSet'->'shopMoney'->>'currencyCode' as currency
          from shopify_object
          where kind = 'order'
            and lower(payload->>'email') = ${email}
            ${shopDomain ? sql`and shop_domain = ${shopDomain}` : sql`and false`}
          order by (payload->>'createdAt')::timestamptz desc nulls last
          limit 50
        `),
      ],
    );
    const orderRows = rowsFromExecute<{
      amount: string | null;
      created_at: string | null;
      currency: string | null;
      order_id: string;
      order_name: string | null;
    }>(orders);
    const timeline = [
      ...events.map((event) => ({
        at: event.created_at,
        data: event,
        kind: "email_event" as const,
      })),
      ...flowRuns.map((run) => ({
        at: run.started_at,
        data: run,
        kind: "flow_run" as const,
      })),
      ...suppressions.map((suppression) => ({
        at: suppression.created_at,
        data: suppression,
        kind: "suppression" as const,
      })),
      ...consent.map((entry) => ({
        at: entry.occurred_at,
        data: entry,
        kind: "consent" as const,
      })),
      ...orderRows.map((order) => ({
        at: order.created_at,
        data: {
          amount: Number(order.amount || 0),
          currency: order.currency || "NZD",
          order_id: order.order_id,
          order_name: order.order_name,
        },
        kind: "order" as const,
      })),
    ].sort((left, right) => String(right.at).localeCompare(String(left.at)));
    return { subscriber, timeline };
  }

  listEmailLists(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailLists.table, filter);
  }

  retrieveEmailList(id: string) {
    return retrieveRow(this.db, tableConfigs.emailLists.table, id);
  }

  async createEmailLists(rows: AnyRecord[]) {
    const scoped = rows.map((row) => {
      const storeId = requireMessagingStoreId(row, "email list");
      return {
        ...row,
        member_count: Number(row.member_count ?? row.memberCount ?? 0),
        status: row.status ?? "active",
        store_id: storeId,
      };
    });
    const created = await createRows(
      this.db,
      tableConfigs.emailLists.table,
      scoped,
      tableConfigs.emailLists.prefix,
    );
    return Promise.all(
      created.map((list) => this.retrieveEmailList(String(list.id))),
    );
  }

  async updateEmailLists<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    await updateRows(this.db, tableConfigs.emailLists.table, input);
    const rows = Array.isArray(input) ? input : [input];
    if (Array.isArray(input)) {
      return (await Promise.all(
        rows.map((list) => this.retrieveEmailList(String(list.id))),
      )) as UpdateRowsResult<T>;
    }
    return (await this.retrieveEmailList(
      String(rows[0].id),
    )) as UpdateRowsResult<T>;
  }

  deleteEmailLists(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailLists.table, ids);
  }

  async listEmailListMembers(listId: string, options: { limit?: number } = {}) {
    const limit = Math.min(Math.max(Number(options.limit) || 100, 1), 500);
    const rows = await this.db
      .select()
      .from(emailListMembers)
      .where(eq(emailListMembers.listId, listId))
      .orderBy(desc(emailListMembers.addedAt))
      .limit(limit);
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async addEmailListMembers(
    listId: string,
    emails: string[],
    storeId?: string,
  ) {
    const list = await this.retrieveEmailList(listId);
    const scopedStoreId =
      storeId || (typeof list.store_id === "string" ? list.store_id : null);
    if (!scopedStoreId) {
      throw new Error("store_id is required for list members");
    }
    let added = 0;
    for (const raw of emails) {
      const email = normalizeEmail(raw);
      if (!email.includes("@")) continue;
      let subscriber = (
        await this.listEmailSubscribers({
          email,
          store_id: scopedStoreId,
        })
      )[0];
      if (!subscriber) {
        const [created] = await this.createEmailSubscribers([
          {
            _consent_source: "list_import",
            email,
            store_id: scopedStoreId,
            subscribed: true,
            subscription_source: "list_import",
          },
        ]);
        subscriber = created;
      }
      if (!subscriber) continue;
      const inserted = await this.db
        .insert(emailListMembers)
        .values({
          email,
          listId,
          subscriberId: String(subscriber.id),
        })
        .onConflictDoNothing()
        .returning();
      if (inserted.length) added += 1;
    }
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(emailListMembers)
      .where(eq(emailListMembers.listId, listId));
    await this.updateEmailLists({
      id: listId,
      member_count: count ?? 0,
    });
    return { added, member_count: count ?? 0 };
  }

  async removeEmailListMembers(listId: string, emails: string[]) {
    const normalized = emails.map(normalizeEmail).filter(Boolean);
    if (!normalized.length) return { member_count: 0, removed: 0 };
    const removed = await this.db
      .delete(emailListMembers)
      .where(
        and(
          eq(emailListMembers.listId, listId),
          inArray(emailListMembers.email, normalized),
        ),
      )
      .returning();
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(emailListMembers)
      .where(eq(emailListMembers.listId, listId));
    await this.updateEmailLists({
      id: listId,
      member_count: count ?? 0,
    });
    return { member_count: count ?? 0, removed: removed.length };
  }

  async listEmailEvents(filter: AnyRecord = {}) {
    const storeId =
      typeof filter.store_id === "string" ? filter.store_id : undefined;
    const rest = { ...filter };
    delete rest.store_id;
    if (!storeId) {
      return listRows(this.db, tableConfigs.emailEvents.table, rest);
    }
    // email_event has no store_id column — hard-scope via campaign / flow / subscriber ownership.
    const subscriberEmail =
      typeof rest.subscriber_email === "string"
        ? normalizeEmail(rest.subscriber_email)
        : null;
    const result = await this.db.execute(sql`
      select e.*
      from email_event e
      where e.deleted_at is null
        and (
          exists (
            select 1 from email_campaign c
            where c.deleted_at is null
              and c.store_id = ${storeId}
              and (
                c.id = e.campaign_id
                or c.id = e.metadata->>'campaign_id'
              )
          )
          or exists (
            select 1
            from email_flow_run r
            inner join email_flow f on f.id = r.flow_id
            where r.id = e.flow_run_id
              and f.store_id = ${storeId}
              and r.deleted_at is null
              and f.deleted_at is null
          )
          or exists (
            select 1 from email_subscriber s
            where s.store_id = ${storeId}
              and s.deleted_at is null
              and lower(s.email) = lower(e.subscriber_email)
          )
        )
        ${
          subscriberEmail
            ? sql`and lower(e.subscriber_email) = ${subscriberEmail}`
            : sql``
        }
      order by e.created_at desc
      limit 1000
    `);
    return rowsFromExecute<AnyRecord>(result).map((row) => toPublicRecord(row));
  }

  async findCommerceEventSince(input: {
    email: string;
    eventTypes: string[];
    /** Restrict matches to this order id. */
    orderId?: string;
    /** Ignore the order that started this flow (repurchase / win-back stop). */
    excludeOrderId?: string;
    since: Date;
    /** Only this store's events count (hard isolation). */
    storeId: string;
  }) {
    if (input.eventTypes.length === 0) {
      return null;
    }
    const storeId = requireMessagingStoreId(
      { storeId: input.storeId },
      "commerce event lookup",
    );

    const normalizedEmail = normalizeEmail(input.email);
    const [event] = await this.db
      .select()
      .from(commerceEvents)
      .where(
        and(
          eq(commerceEvents.storeId, storeId),
          inArray(commerceEvents.eventType, input.eventTypes),
          gte(commerceEvents.receivedAt, input.since),
          or(
            sql`lower(coalesce(${commerceEvents.payload}->'context'->>'email', '')) = ${normalizedEmail}`,
            sql`lower(coalesce(${commerceEvents.payload}->'payload'->>'email', '')) = ${normalizedEmail}`,
          ),
          ...(input.orderId
            ? [
                or(
                  sql`coalesce(${commerceEvents.payload}->'context'->>'order_id', '') = ${input.orderId}`,
                  sql`coalesce(${commerceEvents.payload}->'payload'->>'order_id', '') = ${input.orderId}`,
                ),
              ]
            : []),
          ...(input.excludeOrderId
            ? [
                sql`coalesce(${commerceEvents.payload}->'context'->>'order_id', ${commerceEvents.payload}->'payload'->>'order_id', '') <> ${input.excludeOrderId}`,
              ]
            : []),
        ),
      )
      .orderBy(desc(commerceEvents.receivedAt))
      .limit(1);

    return event ? toPublicRecord(event as AnyRecord) : null;
  }

  async claimMarketingSendWindow(input: {
    deliveryKey?: string;
    email: string;
    hours: number;
    now?: Date;
    source: string;
    storeId: string;
  }) {
    const storeId = requireMessagingStoreId(
      { storeId: input.storeId },
      "marketing send window",
    );
    const normalizedEmail = normalizeEmail(input.email);
    const now = input.now ?? new Date();
    const hours = Math.max(1, Math.floor(input.hours));
    const threshold = new Date(now.getTime() - hours * 60 * 60 * 1000);
    const deliveryKey = input.deliveryKey?.trim() || null;
    // A retry of the same delivery (same idempotency key, e.g. after a Resend
    // 429/5xx) must pass its own window; any other send still waits it out.
    const [claimed] = await this.db
      .insert(emailMarketingSendStates)
      .values({
        email: normalizedEmail,
        storeId,
        lastAttemptAt: now,
        lastDeliveryKey: deliveryKey,
        lastSource: input.source,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        set: {
          lastAttemptAt: now,
          lastDeliveryKey: deliveryKey,
          lastSource: input.source,
          updatedAt: now,
        },
        setWhere: deliveryKey
          ? or(
              lte(emailMarketingSendStates.lastAttemptAt, threshold),
              eq(emailMarketingSendStates.lastDeliveryKey, deliveryKey),
            )
          : lte(emailMarketingSendStates.lastAttemptAt, threshold),
        target: [
          emailMarketingSendStates.storeId,
          emailMarketingSendStates.email,
        ],
      })
      .returning();

    if (claimed) {
      return {
        allowed: true as const,
        lastAttemptAt: now,
      };
    }

    const [existing] = await this.db
      .select()
      .from(emailMarketingSendStates)
      .where(
        and(
          eq(emailMarketingSendStates.storeId, storeId),
          eq(emailMarketingSendStates.email, normalizedEmail),
        ),
      )
      .limit(1);
    return {
      allowed: false as const,
      lastAttemptAt: existing?.lastAttemptAt ?? null,
      reason: `Marketing email attempted within the last ${hours} hours`,
    };
  }

  async recordMarketingSendAttempt(input: {
    deliveryKey?: string;
    email: string;
    now?: Date;
    source: string;
    storeId: string;
  }) {
    const storeId = requireMessagingStoreId(
      { storeId: input.storeId },
      "marketing send attempt",
    );
    const normalizedEmail = normalizeEmail(input.email);
    const now = input.now ?? new Date();
    const deliveryKey = input.deliveryKey?.trim() || null;
    const [state] = await this.db
      .insert(emailMarketingSendStates)
      .values({
        email: normalizedEmail,
        storeId,
        lastAttemptAt: now,
        lastDeliveryKey: deliveryKey,
        lastSource: input.source,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        set: {
          lastAttemptAt: now,
          lastDeliveryKey: deliveryKey,
          lastSource: input.source,
          updatedAt: now,
        },
        target: [
          emailMarketingSendStates.storeId,
          emailMarketingSendStates.email,
        ],
      })
      .returning();
    return toPublicRecord(state as AnyRecord);
  }

  retrieveEmailEvent(id: string) {
    return retrieveRow(this.db, tableConfigs.emailEvents.table, id);
  }

  createEmailEvents(rows: AnyRecord[]) {
    return createRows(
      this.db,
      tableConfigs.emailEvents.table,
      rows,
      tableConfigs.emailEvents.prefix,
    );
  }

  updateEmailEvents<T extends RowInput>(input: T) {
    return updateRows(this.db, tableConfigs.emailEvents.table, input);
  }

  deleteEmailEvents(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailEvents.table, ids);
  }

  listEmailCampaigns(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailCampaigns.table, filter);
  }

  async listDueScheduledEmailCampaigns(now = new Date(), limit = 100) {
    const rows = await this.db
      .select()
      .from(emailCampaigns)
      .where(
        and(
          eq(emailCampaigns.status, "scheduled"),
          lte(emailCampaigns.scheduledAt, now),
          isNull(emailCampaigns.deletedAt),
        ),
      )
      .orderBy(emailCampaigns.scheduledAt)
      .limit(limit);
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  retrieveEmailCampaign(id: string) {
    return retrieveRow(this.db, tableConfigs.emailCampaigns.table, id);
  }

  async listEmailCampaignRevisions(campaignId: string) {
    const rows = await this.db
      .select()
      .from(emailCampaignRevisions)
      .where(eq(emailCampaignRevisions.campaignId, campaignId))
      .orderBy(desc(emailCampaignRevisions.version));
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async retrieveEmailCampaignRevision(id: string) {
    const [row] = await this.db
      .select()
      .from(emailCampaignRevisions)
      .where(eq(emailCampaignRevisions.id, id))
      .limit(1);
    if (!row) {
      throw new Error(`Campaign revision not found: ${id}`);
    }
    return toPublicRecord(row as AnyRecord);
  }

  private async snapshotEmailCampaignRevision(
    campaignId: string,
    options: {
      createdBy?: string | null;
      frozen?: boolean;
      reuseFrozen?: boolean;
    } = {},
  ) {
    return this.withVersionLock(`campaign:${campaignId}`, async (db) => {
      const campaign = await retrieveRow(db, emailCampaigns, campaignId);
      if (
        options.reuseFrozen &&
        typeof campaign.send_revision_id === "string" &&
        campaign.send_revision_id
      ) {
        return retrieveRow(
          db,
          emailCampaignRevisions,
          campaign.send_revision_id,
        );
      }
      const template = await retrieveRow(
        db,
        emailTemplates,
        String(campaign.template_id),
      );
      const templateVersionId =
        typeof template.published_version_id === "string"
          ? template.published_version_id
          : null;
      if (!templateVersionId) {
        throw new Error(
          `Template ${String(template.id)} must be published before it can be used by a campaign`,
        );
      }
      const [latest] = await db
        .select({
          version: sql<number>`coalesce(max(${emailCampaignRevisions.version}), 0)::int`,
        })
        .from(emailCampaignRevisions)
        .where(eq(emailCampaignRevisions.campaignId, campaignId));
      const id = createId("emcr");
      const campaignContext =
        campaign.context && typeof campaign.context === "object"
          ? (campaign.context as Record<string, unknown>)
          : {};
      const utm =
        campaignContext.utm && typeof campaignContext.utm === "object"
          ? (campaignContext.utm as Record<string, unknown>)
          : null;
      const [revision] = await db
        .insert(emailCampaignRevisions)
        .values({
          audienceDefinition: campaign.subscriber_filter ?? null,
          campaignId,
          context: campaign.context ?? null,
          createdBy: options.createdBy ?? null,
          frozenAt: options.frozen ? new Date() : null,
          id,
          scheduledAt:
            campaign.scheduled_at instanceof Date
              ? campaign.scheduled_at
              : typeof campaign.scheduled_at === "string"
                ? new Date(campaign.scheduled_at)
                : null,
          subject: String(campaign.subject),
          templateId: String(template.id),
          templateVersionId,
          utm,
          version: Number(latest?.version ?? 0) + 1,
        })
        .returning();
      await db
        .update(emailCampaigns)
        .set({
          draftRevisionId: id,
          ...(options.frozen ? { sendRevisionId: id } : {}),
          updatedAt: new Date(),
        })
        .where(eq(emailCampaigns.id, campaignId));
      return toPublicRecord(revision as AnyRecord);
    });
  }

  async ensureCampaignSendRevision(campaignId: string) {
    return this.snapshotEmailCampaignRevision(campaignId, {
      frozen: true,
      reuseFrozen: true,
    });
  }

  async resolveCampaignRevisionTemplate(revisionId: string) {
    const revision = await this.retrieveEmailCampaignRevision(revisionId);
    return this.resolveEmailTemplateForDelivery(
      String(revision.template_id),
      String(revision.template_version_id),
    );
  }

  async createEmailCampaigns(rows: AnyRecord[]) {
    const scoped = rows.map((row) => {
      const storeId = requireMessagingStoreId(row, "email campaign");
      return { ...row, store_id: storeId };
    });
    const created = await createRows(
      this.db,
      tableConfigs.emailCampaigns.table,
      scoped,
      tableConfigs.emailCampaigns.prefix,
    );
    for (const row of created) {
      await this.snapshotEmailCampaignRevision(String(row.id));
    }
    return Promise.all(
      created.map((row) => this.retrieveEmailCampaign(String(row.id))),
    );
  }

  async updateEmailCampaigns<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    const rows = Array.isArray(input) ? input : [input];
    await updateRows(this.db, tableConfigs.emailCampaigns.table, input);
    for (const row of rows) {
      const changedContent =
        "subject" in row ||
        "template_id" in row ||
        "templateId" in row ||
        "subscriber_filter" in row ||
        "subscriberFilter" in row ||
        "context" in row ||
        "scheduled_at" in row ||
        "scheduledAt" in row;
      if (changedContent) {
        await this.snapshotEmailCampaignRevision(String(row.id));
      }
    }
    if (Array.isArray(input)) {
      return (await Promise.all(
        rows.map((row) => this.retrieveEmailCampaign(String(row.id))),
      )) as UpdateRowsResult<T>;
    }
    return (await this.retrieveEmailCampaign(
      String(rows[0].id),
    )) as UpdateRowsResult<T>;
  }

  deleteEmailCampaigns(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailCampaigns.table, ids);
  }

  async duplicateEmailCampaign(campaignId: string) {
    const campaign = await this.retrieveEmailCampaign(campaignId);
    const [created] = await this.createEmailCampaigns([
      {
        context: campaign.context ?? null,
        name: `${String(campaign.name)} (copy)`,
        status: "draft",
        store_id: campaign.store_id,
        subject: campaign.subject,
        subscriber_filter: campaign.subscriber_filter ?? null,
        template_id: campaign.template_id,
      },
    ]);
    return created;
  }

  async duplicateEmailFlow(flowId: string) {
    const flow = await this.retrieveEmailFlow(flowId);
    const [created] = await this.createEmailFlows([
      {
        description: flow.description ?? null,
        graph_document: flow.graph_document ?? null,
        message_kind: flow.message_kind ?? "marketing",
        name: `${String(flow.name)} (copy)`,
        reentry_duration: flow.reentry_duration ?? null,
        reentry_mode: flow.reentry_mode ?? "never",
        reentry_unit: flow.reentry_unit ?? null,
        status: "draft",
        steps: flow.steps ?? [],
        store_id: flow.store_id,
        tags: flow.tags ?? [],
        trigger_conditions: flow.trigger_conditions ?? null,
        trigger_delay_hours: flow.trigger_delay_hours ?? 0,
        trigger_event: flow.trigger_event,
      },
    ]);
    return created;
  }

  async duplicateEmailTemplate(templateId: string) {
    const template = await this.retrieveEmailTemplate(templateId);
    const [created] = await this.createEmailTemplates([
      {
        category: template.category ?? null,
        document: template.document ?? null,
        editor_kind: template.editor_kind ?? "legacy_html",
        html_content: template.html_content,
        is_active: false,
        name: `${String(template.name)} (copy)`,
        preview_text: template.preview_text ?? null,
        store_id: template.store_id,
        subject: template.subject,
        text_content: template.text_content ?? null,
        variables: template.variables ?? null,
      },
    ]);
    return created;
  }

  listEmailProductWatches(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailProductWatches.table, filter);
  }

  retrieveEmailProductWatch(id: string) {
    return retrieveRow(this.db, tableConfigs.emailProductWatches.table, id);
  }

  createEmailProductWatches(rows: AnyRecord[]) {
    return createRows(
      this.db,
      tableConfigs.emailProductWatches.table,
      rows,
      tableConfigs.emailProductWatches.prefix,
    );
  }

  async ensureCartPriceDropWatches(input: {
    email: string;
    items: Array<{
      context: AnyRecord;
      currencyCode?: string;
      productId: string;
      referencePrice: number;
      variantId?: string;
    }>;
  }) {
    if (input.items.length === 0) return [];
    const now = new Date();
    const inserted = await this.db
      .insert(emailProductWatches)
      .values(
        input.items.map((item) => ({
          alertType: "cart-price-drop" as const,
          context: item.context,
          createdAt: now,
          currencyCode: item.currencyCode,
          email: normalizeEmail(input.email),
          id: createId("emwatch"),
          productId: item.productId,
          referencePrice: item.referencePrice,
          updatedAt: now,
          variantId: item.variantId,
        })),
      )
      .onConflictDoNothing()
      .returning();
    return inserted.map((row) => toPublicRecord(row as AnyRecord));
  }

  async completeCartPriceDropWatches(email: string) {
    return this.db
      .update(emailProductWatches)
      .set({ notified: true, notifiedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(emailProductWatches.alertType, "cart-price-drop"),
          eq(emailProductWatches.email, normalizeEmail(email)),
          eq(emailProductWatches.notified, false),
          isNull(emailProductWatches.deletedAt),
        ),
      )
      .returning();
  }

  updateEmailProductWatches<T extends RowInput>(input: T) {
    return updateRows(this.db, tableConfigs.emailProductWatches.table, input);
  }

  deleteEmailProductWatches(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailProductWatches.table, ids);
  }

  listEmailDiscountCodes(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.emailDiscountCodes.table, filter);
  }

  retrieveEmailDiscountCode(id: string) {
    return retrieveRow(this.db, tableConfigs.emailDiscountCodes.table, id);
  }

  createEmailDiscountCodes(rows: AnyRecord[]) {
    return createRows(
      this.db,
      tableConfigs.emailDiscountCodes.table,
      rows,
      tableConfigs.emailDiscountCodes.prefix,
    );
  }

  updateEmailDiscountCodes<T extends RowInput>(input: T) {
    return updateRows(this.db, tableConfigs.emailDiscountCodes.table, input);
  }

  deleteEmailDiscountCodes(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.emailDiscountCodes.table, ids);
  }

  listSignupForms(filter: AnyRecord = {}) {
    return listRows(this.db, tableConfigs.signupForms.table, filter);
  }

  retrieveSignupForm(id: string) {
    return retrieveRow(this.db, tableConfigs.signupForms.table, id);
  }

  async listSignupFormVersions(formId: string) {
    const rows = await this.db
      .select()
      .from(signupFormVersions)
      .where(eq(signupFormVersions.formId, formId))
      .orderBy(desc(signupFormVersions.version));
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async retrieveSignupFormVersion(id: string) {
    const [row] = await this.db
      .select()
      .from(signupFormVersions)
      .where(eq(signupFormVersions.id, id))
      .limit(1);
    if (!row) {
      throw new Error(`Signup form version not found: ${id}`);
    }
    return toPublicRecord(row as AnyRecord);
  }

  async deleteSignupFormVersion(formId: string, versionId: string) {
    const form = await this.retrieveSignupForm(formId);
    if (
      form.published_version_id === versionId ||
      form.draft_version_id === versionId
    ) {
      throw new Error("The current published form snapshot cannot be deleted");
    }
    const deleted = await this.db
      .delete(signupFormVersions)
      .where(
        and(
          eq(signupFormVersions.formId, formId),
          eq(signupFormVersions.id, versionId),
        ),
      )
      .returning({ id: signupFormVersions.id });
    return { deleted: deleted.length > 0, id: versionId };
  }

  async publishSignupFormVersion(formId: string, versionId?: string) {
    const form = await this.retrieveSignupForm(formId);
    const previousPublishedId =
      typeof form.published_version_id === "string"
        ? form.published_version_id
        : null;
    const targetId =
      versionId ?? String((await this.snapshotSignupFormVersion(formId)).id);
    const version = await this.retrieveSignupFormVersion(targetId);
    const versionFormId =
      typeof version.form_id === "string"
        ? version.form_id
        : typeof version.formId === "string"
          ? version.formId
          : null;
    if (versionFormId !== formId) {
      throw new Error(
        `Signup form version ${targetId} does not belong to ${formId}`,
      );
    }
    const publishedAt = new Date();
    await this.db
      .update(signupFormVersions)
      .set({ publishedAt })
      .where(eq(signupFormVersions.id, targetId));
    await this.db
      .update(signupForms)
      .set({
        document: version.document,
        draftVersionId: targetId,
        publishedAt,
        publishedVersionId: targetId,
        status: "published",
        updatedAt: publishedAt,
      })
      .where(eq(signupForms.id, formId));
    if (previousPublishedId && previousPublishedId !== targetId) {
      await this.db
        .delete(signupFormVersions)
        .where(
          and(
            eq(signupFormVersions.formId, formId),
            eq(signupFormVersions.id, previousPublishedId),
          ),
        );
    }
    return this.retrieveSignupFormVersion(targetId);
  }

  createSignupFormVersion(
    formId: string,
    createdBy?: string | null,
    document?: AnyRecord,
  ) {
    return this.snapshotSignupFormVersion(formId, { createdBy, document });
  }

  private async snapshotSignupFormVersion(
    formId: string,
    options: { createdBy?: string | null; document?: AnyRecord } = {},
  ) {
    return this.withVersionLock(`form:${formId}`, async (db) => {
      const form = await retrieveRow(db, signupForms, formId);
      const [latest] = await db
        .select({
          version: sql<number>`coalesce(max(${signupFormVersions.version}), 0)::int`,
        })
        .from(signupFormVersions)
        .where(eq(signupFormVersions.formId, formId));
      const id = createId("formv");
      const document = options.document ?? (form.document as AnyRecord);
      const [version] = await db
        .insert(signupFormVersions)
        .values({
          createdBy: options.createdBy ?? null,
          document,
          formId,
          id,
          publishedAt: null,
          schemaVersion:
            typeof document?.schema_version === "number"
              ? document.schema_version
              : 1,
          version: Number(latest?.version ?? 0) + 1,
        })
        .returning();
      return toPublicRecord(version as AnyRecord);
    });
  }

  async createSignupForms(rows: AnyRecord[]) {
    const scoped = rows.map((row) => {
      const storeId = requireMessagingStoreId(row, "signup form");
      return { ...row, store_id: storeId };
    });
    const created = await createRows(
      this.db,
      tableConfigs.signupForms.table,
      scoped,
      tableConfigs.signupForms.prefix,
    );
    for (const row of created) {
      if (row.status === "published") {
        await this.publishSignupFormVersion(String(row.id));
      }
    }
    return Promise.all(
      created.map((row) => this.retrieveSignupForm(String(row.id))),
    );
  }

  async updateSignupForms<T extends RowInput>(
    input: T,
  ): Promise<UpdateRowsResult<T>> {
    const rows = Array.isArray(input) ? input : [input];
    const sanitized = rows.map(
      ({ _publish: _publish, _created_by: _createdBy, ...row }) => ({
        ...row,
        draft_version_id: null,
      }),
    );
    await updateRows(
      this.db,
      tableConfigs.signupForms.table,
      Array.isArray(input) ? sanitized : sanitized[0],
    );
    for (const row of rows) {
      if (row._publish === true) {
        await this.publishSignupFormVersion(String(row.id));
      }
    }
    if (Array.isArray(input)) {
      return (await Promise.all(
        rows.map((row) => this.retrieveSignupForm(String(row.id))),
      )) as UpdateRowsResult<T>;
    }
    return (await this.retrieveSignupForm(
      String(rows[0].id),
    )) as UpdateRowsResult<T>;
  }

  deleteSignupForms(ids: string | string[]) {
    return deleteRows(this.db, tableConfigs.signupForms.table, ids);
  }

  // The single published form of a given type that the storefront should render.
  // Most-recently published wins if more than one is somehow live.
  async getActiveSignupForm(type: SignupFormType = "popup", storeId?: string) {
    const rows = await listRows(this.db, tableConfigs.signupForms.table, {
      type,
      status: "published",
      ...(storeId ? { store_id: storeId } : {}),
    });
    return this.publishedSignupForm(this.latestPublishedSignupForm(rows));
  }

  // Popup and flyout share the storefront overlay slot per store. Only one can
  // be active at a time, so the most recently published supported overlay wins.
  async getActiveOverlaySignupForm(storeId?: string) {
    const rows = await listRows(this.db, tableConfigs.signupForms.table, {
      status: "published",
      type: ["popup", "flyout"],
      ...(storeId ? { store_id: storeId } : {}),
    });
    return this.publishedSignupForm(this.latestPublishedSignupForm(rows));
  }

  private latestPublishedSignupForm(rows: AnyRecord[]) {
    const sorted = [...rows].sort((left, right) => {
      const publishedAt = (row: AnyRecord) => {
        const value = row.published_at;
        const timestamp =
          value instanceof Date
            ? value.getTime()
            : typeof value === "string"
              ? new Date(value).getTime()
              : 0;
        return Number.isFinite(timestamp) ? timestamp : 0;
      };
      return publishedAt(right) - publishedAt(left);
    });
    return sorted[0] ?? null;
  }

  private async publishedSignupForm(form: AnyRecord | null) {
    if (!form || typeof form.published_version_id !== "string") {
      return form;
    }
    const version = await this.retrieveSignupFormVersion(
      form.published_version_id,
    );
    return { ...form, document: version.document, version_id: version.id };
  }

  async incrementSignupFormCounter(
    id: string,
    field: "submitted" | "impressions",
  ) {
    const column = signupForms[field];
    await this.db
      .update(signupForms)
      .set({ [field]: sql`${column} + 1`, updatedAt: new Date() })
      .where(eq(signupForms.id, id));
  }

  async subscribeWithStatus(
    email: string,
    options: {
      first_name?: string;
      firstName?: string;
      last_name?: string;
      lastName?: string;
      source?: string;
      store_id?: string;
      storeId?: string;
      properties?: SubscriberProperties;
    } = {},
  ) {
    const normalizedEmail = normalizeEmail(email);
    const firstName = options.first_name ?? options.firstName;
    const lastName = options.last_name ?? options.lastName;
    const storeId = await resolveStoreId({
      storeId: options.store_id ?? options.storeId,
      shopDomain:
        typeof options.properties?.shopify_shop === "string"
          ? options.properties.shopify_shop
          : undefined,
      fallbackToPrimary: false,
    });

    await this.clearSuppression(normalizedEmail, "unsubscribe", storeId);
    let subscriber = (
      await this.listEmailSubscribers({
        email: normalizedEmail,
        store_id: storeId,
      })
    )[0];

    if (!subscriber) {
      const [inserted] = await this.db
        .insert(emailSubscribers)
        .values({
          email: normalizedEmail,
          firstName: firstName ?? null,
          id: createId("emsub"),
          lastName: lastName ?? null,
          properties: options.properties ?? null,
          storeId,
          subscribed: true,
          subscribedAt: new Date(),
          subscriptionSource: options.source ?? null,
        })
        .onConflictDoNothing()
        .returning();
      if (inserted) {
        await this.recordConsentEvent({
          action: "subscribed",
          email: normalizedEmail,
          source: options.source ?? "unknown",
          store_id: storeId,
        });
        return {
          subscriber: toPublicRecord(inserted as AnyRecord),
          welcomeEligible: true,
        };
      }

      // Another request inserted the same active email between our read and
      // insert. Continue through the transition path using its row.
      subscriber = (
        await this.listEmailSubscribers({
          email: normalizedEmail,
          store_id: storeId,
        })
      )[0];
      if (!subscriber) {
        throw new Error("Could not retrieve concurrently created subscriber");
      }
    }

    const mergedProperties = options.properties
      ? {
          ...(subscriber.properties as AnyRecord | null),
          ...options.properties,
        }
      : undefined;
    const [transitioned] = await this.db
      .update(emailSubscribers)
      .set({
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(mergedProperties ? { properties: mergedProperties } : {}),
        subscribed: true,
        subscribedAt: new Date(),
        subscriptionSource:
          options.source ??
          (typeof subscriber.subscription_source === "string"
            ? subscriber.subscription_source
            : null),
        unsubscribedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(emailSubscribers.id, String(subscriber.id)),
          eq(emailSubscribers.subscribed, false),
          isNull(emailSubscribers.deletedAt),
        ),
      )
      .returning();
    if (transitioned) {
      await this.recordConsentEvent({
        action: "subscribed",
        email: normalizedEmail,
        source: options.source ?? "resubscribe",
        store_id: storeId,
      });
      return {
        subscriber: toPublicRecord(transitioned as AnyRecord),
        welcomeEligible: true,
      };
    }

    // The subscriber was already active, or another concurrent request won the
    // transition. Refresh before merging metadata so we do not reset the
    // winner's subscribed_at timestamp.
    const current =
      (
        await this.listEmailSubscribers({
          email: normalizedEmail,
          store_id: storeId,
        })
      )[0] ?? subscriber;
    const updated = await this.updateEmailSubscribers({
      id: current.id,
      ...(firstName ? { first_name: firstName } : {}),
      ...(lastName ? { last_name: lastName } : {}),
      ...(options.properties
        ? {
            properties: {
              ...(current.properties as AnyRecord | null),
              ...options.properties,
            },
          }
        : {}),
      subscribed: true,
      subscribed_at: current.subscribed_at ?? new Date(),
      subscription_source: options.source ?? current.subscription_source,
      unsubscribed_at: null,
    });

    return {
      subscriber: updated ?? current,
      welcomeEligible: false,
    };
  }

  async subscribe(
    email: string,
    options: {
      first_name?: string;
      firstName?: string;
      last_name?: string;
      lastName?: string;
      source?: string;
      store_id?: string;
      storeId?: string;
      properties?: SubscriberProperties;
    } = {},
  ) {
    return (await this.subscribeWithStatus(email, options)).subscriber;
  }

  async unsubscribe(email: string, storeId?: string) {
    const normalizedEmail = normalizeEmail(email);
    const scopedStoreId = storeId
      ? requireMessagingStoreId({ storeId }, "unsubscribe")
      : null;
    if (!scopedStoreId) {
      throw new Error("store_id is required to unsubscribe");
    }
    const existing = await this.listEmailSubscribers({
      email: normalizedEmail,
      store_id: scopedStoreId,
    });
    await this.recordSuppression(
      normalizedEmail,
      "unsubscribe",
      "preferences",
      scopedStoreId,
    );

    if (existing.length === 0) {
      return null;
    }

    const updated = await this.updateEmailSubscribers({
      _consent_source: "preferences",
      id: existing[0].id,
      subscribed: false,
      unsubscribed_at: new Date(),
    });
    return updated;
  }

  async createEmailPreferenceLink(
    email: string,
    purpose: "unsubscribe" | "preferences" = "unsubscribe",
    options: {
      expiresInSeconds?: number;
      store_id?: string;
      storeId?: string;
    } = {},
  ) {
    const storeId = requireMessagingStoreId(
      {
        store_id: options.store_id,
        storeId: options.storeId,
      },
      "preference link",
    );
    const expiresInSeconds =
      options.expiresInSeconds ?? PREFERENCE_LINK_TTL_SECONDS;
    if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 60) {
      throw new Error("Preference link expiry must be at least 60 seconds");
    }

    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    await this.db.insert(emailPreferenceLinks).values({
      email: normalizeEmail(email),
      expiresAt,
      purpose,
      storeId,
      tokenHash: preferenceLinkTokenHash(token),
    });
    return { expiresAt, storeId, token };
  }

  async resolveEmailPreferenceLink(
    token: string,
    purpose: "unsubscribe" | "preferences" = "unsubscribe",
  ) {
    if (!PREFERENCE_LINK_TOKEN_PATTERN.test(token)) {
      return null;
    }
    const [link] = await this.db
      .select({
        email: emailPreferenceLinks.email,
        expiresAt: emailPreferenceLinks.expiresAt,
        storeId: emailPreferenceLinks.storeId,
      })
      .from(emailPreferenceLinks)
      .where(
        and(
          eq(emailPreferenceLinks.tokenHash, preferenceLinkTokenHash(token)),
          eq(emailPreferenceLinks.purpose, purpose),
          gt(emailPreferenceLinks.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return link ?? null;
  }

  getActiveFlowsForEvent(triggerEvent: string, storeId?: string) {
    // Hard isolation: never fan out across stores when scope is missing.
    if (!storeId) {
      return Promise.resolve([] as AnyRecord[]);
    }
    return this.listEmailFlows({
      status: "active",
      trigger_event: triggerEvent,
      store_id: storeId,
    });
  }

  async resolveDeliveryAccount(storeId?: string | null) {
    if (storeId) {
      const delivery = await storeDeliveryCredentials(storeId);
      return {
        apiKey: delivery.apiKey,
        senderEmail: delivery.senderEmail,
        senderName: delivery.senderName,
        storeId,
      };
    }
    const installation = await installationRow();
    if (!installation.delivery_enabled) {
      const { EmailDeliveryDisabledError } =
        await import("@ermes/core/installation");
      throw new EmailDeliveryDisabledError();
    }
    const { unseal } = await import("@ermes/core/secret-box");
    const apiKey = installation.credentials.resendApiKey
      ? unseal(installation.credentials.resendApiKey, "resendApiKey")
      : process.env.RESEND_API_KEY;
    const runtime = await this.getRuntimeSettings();
    if (!apiKey || !runtime.emailFrom) {
      throw new Error(
        "Configure the email provider and sender before enabling delivery",
      );
    }
    return {
      apiKey,
      senderEmail: runtime.emailFrom,
      senderName: runtime.emailSenderName,
      storeId: null,
    };
  }

  /**
   * Resolve send attribution for Resend webhooks / Ermes tracking pixels.
   * Prefers an existing email_event by message_id, then delivery ledger by
   * provider_id or idempotency_key.
   */
  async resolveEmailSendAttribution(input: {
    idempotencyKey?: string | null;
    messageId?: string | null;
  }) {
    const messageId =
      typeof input.messageId === "string" && input.messageId
        ? input.messageId
        : null;
    const idempotencyKey =
      typeof input.idempotencyKey === "string" && input.idempotencyKey
        ? input.idempotencyKey
        : null;

    if (messageId) {
      const existing = await this.listEmailEvents({ message_id: messageId });
      const hit =
        existing.find((row) => typeof row.template_id === "string") ??
        existing[0];
      if (hit) {
        return {
          campaign_id:
            typeof hit.campaign_id === "string" ? hit.campaign_id : null,
          flow_run_id:
            typeof hit.flow_run_id === "string" ? hit.flow_run_id : null,
          flow_step_key:
            typeof hit.flow_step_key === "string" ? hit.flow_step_key : null,
          message_id: messageId,
          sent_at: engagementSentAt(
            existing.find((row) => row.event_type === "sent")?.created_at,
          ),
          subscriber_email:
            typeof hit.subscriber_email === "string"
              ? hit.subscriber_email
              : null,
          template_id:
            typeof hit.template_id === "string" ? hit.template_id : null,
          template_version_id:
            typeof hit.template_version_id === "string"
              ? hit.template_version_id
              : null,
        };
      }

      const [byProvider] = await this.db
        .select()
        .from(emailDeliveryLedger)
        .where(eq(emailDeliveryLedger.providerId, messageId))
        .limit(1);
      if (byProvider) {
        return {
          campaign_id: byProvider.campaignId ?? null,
          flow_run_id: byProvider.flowRunId ?? null,
          flow_step_key: null,
          message_id: messageId,
          sent_at: engagementSentAt(byProvider.createdAt),
          subscriber_email: byProvider.recipientEmail ?? null,
          template_id: byProvider.templateId ?? null,
          template_version_id: byProvider.templateVersionId ?? null,
        };
      }
    }

    if (idempotencyKey) {
      const [byKey] = await this.db
        .select()
        .from(emailDeliveryLedger)
        .where(eq(emailDeliveryLedger.idempotencyKey, idempotencyKey))
        .limit(1);
      if (byKey) {
        return {
          campaign_id: byKey.campaignId ?? null,
          flow_run_id: byKey.flowRunId ?? null,
          flow_step_key: null,
          message_id: byKey.providerId ?? null,
          sent_at: engagementSentAt(byKey.createdAt),
          subscriber_email: byKey.recipientEmail ?? null,
          template_id: byKey.templateId ?? null,
          template_version_id: byKey.templateVersionId ?? null,
        };
      }
    }

    return null;
  }

  async logEmailEvent(data: {
    campaign_id?: string | null;
    flow_step_key?: string | null;
    flow_run_id?: string | null;
    event_type:
      | "sent"
      | "delivered"
      | "opened"
      | "clicked"
      | "bounced"
      | "complained"
      | "skipped";
    message_id?: string | null;
    metadata?: AnyRecord | null;
    provider_event_id?: string | null;
    subscriber_email: string;
    template_id?: string | null;
    template_version_id?: string | null;
  }) {
    if (data.provider_event_id) {
      const existing = await this.listEmailEvents({
        provider_event_id: data.provider_event_id,
      });
      if (existing[0]) {
        return existing[0];
      }
    }

    try {
      const [event] = await this.createEmailEvents([
        {
          ...data,
          subscriber_email: normalizeEmail(data.subscriber_email),
        },
      ]);
      return event;
    } catch (error) {
      if (data.provider_event_id) {
        const existing = await this.listEmailEvents({
          provider_event_id: data.provider_event_id,
        });
        if (existing[0]) {
          return existing[0];
        }
      }
      throw error;
    }
  }

  /**
   * Apply a Resend deliverability webhook atomically.
   * INSERT … ON CONFLICT DO NOTHING RETURNING picks the first writer for a
   * provider_event_id; the store's suppression and profile update run only for
   * that writer, in the same transaction. A Resend retry (or a concurrent
   * duplicate) can therefore never double-count a bounce, and a failure rolls
   * back the event row so the retry is applied in full.
   *
   * Hard store isolation: side effects need the sending store's id and touch
   * only that store. Without it only the event is logged.
   */
  async applyResendDeliverabilityEvent(input: {
    campaign_id?: string | null;
    event_type:
      "sent" | "delivered" | "opened" | "clicked" | "bounced" | "complained";
    flow_run_id?: string | null;
    flow_step_key?: string | null;
    message_id?: string | null;
    metadata?: AnyRecord | null;
    provider_event_id: string;
    store_id?: string | null;
    subscriber_email: string;
    template_id?: string | null;
    template_version_id?: string | null;
  }): Promise<{ duplicate: boolean; event: AnyRecord | null }> {
    const providerEventId = input.provider_event_id.trim();
    if (!providerEventId) {
      throw new Error("provider_event_id is required for Resend idempotency");
    }
    const subscriberEmail = normalizeEmail(input.subscriber_email);
    const eventId = createId(tableConfigs.emailEvents.prefix);

    return this.db.transaction(async (tx) => {
      const inserted = await tx.execute(sql`
        insert into email_event (
          id,
          campaign_id,
          flow_step_key,
          flow_run_id,
          event_type,
          message_id,
          metadata,
          provider_event_id,
          subscriber_email,
          template_id,
          template_version_id
        ) values (
          ${eventId},
          ${input.campaign_id ?? null},
          ${input.flow_step_key ?? null},
          ${input.flow_run_id ?? null},
          ${input.event_type},
          ${input.message_id ?? null},
          ${JSON.stringify(input.metadata ?? {})}::jsonb,
          ${providerEventId},
          ${subscriberEmail},
          ${input.template_id ?? null},
          ${input.template_version_id ?? null}
        )
        on conflict (provider_event_id) where provider_event_id is not null
        do nothing
        returning *
      `);
      const rows = rowsFromExecute<AnyRecord>(inserted);
      if (!rows[0]) {
        return { duplicate: true, event: null };
      }
      const event = toPublicRecord(rows[0]);

      if (
        (input.event_type === "bounced" || input.event_type === "complained") &&
        input.store_id
      ) {
        await tx
          .insert(messageSuppressions)
          .values({
            active: true,
            email: subscriberEmail,
            reason: input.event_type === "bounced" ? "bounce" : "complaint",
            source: "resend",
            storeId: input.store_id,
          })
          .onConflictDoUpdate({
            set: { active: true, source: "resend" },
            target: [
              messageSuppressions.storeId,
              messageSuppressions.email,
              messageSuppressions.channel,
              messageSuppressions.reason,
            ],
          });

        await tx.execute(sql`
          update email_subscriber
          set
            properties = jsonb_set(
              jsonb_set(
                jsonb_set(
                  coalesce(properties, '{}'::jsonb),
                  '{email_status}',
                  to_jsonb(${input.event_type}::text),
                  true
                ),
                '{last_issue_at}',
                to_jsonb(now()::text),
                true
              ),
              '{issue_count}',
              to_jsonb(coalesce((properties->>'issue_count')::int, 0) + 1),
              true
            ),
            updated_at = now()
          where store_id = ${input.store_id}
            and lower(email) = ${subscriberEmail}
            and deleted_at is null
        `);
      }

      return { duplicate: false, event };
    });
  }

  async triggerFlow(
    flowId: string,
    email: string,
    context: AnyRecord,
    messageKind: MessageKind = "marketing",
    sourceEventId?: string,
    startAfter?: Date,
  ) {
    const normalizedEmail = normalizeEmail(email);
    const flow = await this.retrieveEmailFlow(flowId);
    const flowStoreId = requireMessagingStoreId(flow, "email flow");
    // Hard isolation: the trigger's store must be the flow's store.
    const contextStoreId = await resolveStrictStoreId(context).catch(
      (error: unknown) => {
        throw error instanceof StoreScopeError
          ? error
          : new StoreScopeError("Flow trigger has no store scope");
      },
    );
    if (contextStoreId !== flowStoreId) {
      throw new StoreScopeError(
        `Flow ${flowId} belongs to ${flowStoreId}, not ${contextStoreId}`,
      );
    }
    const jobId = await sendJob(
      queueNames.startFlow,
      {
        context: {
          ...context,
          store_id: flowStoreId,
          __message_kind: messageKind,
          email: normalizedEmail,
        },
        email: normalizedEmail,
        flowId,
        messageKind,
        sourceEventId,
      },
      startAfter ? { startAfter } : {},
    );

    return { jobId };
  }

  async triggerFlowsForEvent(
    triggerEvent: string,
    email: string,
    context: AnyRecord,
    messageKind: MessageKind = "marketing",
    sourceEventId?: string,
  ): Promise<FlowTriggerResult[]> {
    // Hard isolation: every store/shop signal in the context must name the
    // same single store. Missing or conflicting scope triggers nothing.
    let storeId: string;
    try {
      storeId = await resolveStrictStoreId(context);
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "store scope unresolved";
      console.warn("[store-isolation] flow trigger rejected", {
        reason,
        sourceEventId,
        triggerEvent,
      });
      return [
        {
          flowId: "",
          flowName: "",
          jobId: undefined,
          reason: `store_id required to trigger flows: ${reason}`,
          skipped: true,
        },
      ];
    }
    const flows = await this.getActiveFlowsForEvent(triggerEvent, storeId);
    const normalizedEmail = normalizeEmail(email);
    const subscribers = await this.listEmailSubscribers({
      email: normalizedEmail,
      store_id: storeId,
    });
    const subscriber = subscribers[0] ?? null;
    const results: FlowTriggerResult[] = [];

    for (const flow of flows) {
      if (flow.store_id !== storeId) {
        // Defence in depth: the query is store-scoped, so this never matches.
        results.push({
          flowId: String(flow.id),
          flowName: String(flow.name),
          jobId: undefined,
          reason: "Flow belongs to another store (hard isolation)",
          skipped: true,
        });
        continue;
      }
      const effectiveMessageKind = resolveFlowMessageKind(
        flow.message_kind,
        messageKind,
      );
      const conditions =
        flow.trigger_conditions as TriggerConditionInput | null;
      if (!evaluateTriggerConditions(conditions, subscriber, context)) {
        results.push({
          flowId: String(flow.id),
          flowName: String(flow.name),
          jobId: undefined,
          reason: "Trigger conditions not met",
          skipped: true,
        });
        continue;
      }

      const canEnter = await this.checkFlowReentry(flow, normalizedEmail);
      if (!canEnter.allowed) {
        results.push({
          flowId: String(flow.id),
          flowName: String(flow.name),
          jobId: undefined,
          reason: canEnter.reason,
          skipped: true,
        });
        continue;
      }

      const result = await this.triggerFlow(
        String(flow.id),
        normalizedEmail,
        {
          ...subscriberSnapshot(subscriber),
          ...context,
          store_id: storeId,
          __trigger_event: triggerEvent,
        },
        effectiveMessageKind,
        sourceEventId,
        Number(flow.trigger_delay_hours ?? 0) > 0
          ? new Date(
              Date.now() + Number(flow.trigger_delay_hours) * 60 * 60 * 1000,
            )
          : undefined,
      );
      results.push({
        flowId: String(flow.id),
        flowName: String(flow.name),
        ...result,
      });
    }

    return results;
  }

  async cancelFlowRun(flowRunId: string) {
    const run = await this.retrieveEmailFlowRun(flowRunId);
    if (run.status !== "running") {
      throw new Error(
        `Cannot cancel flow run with status: ${String(run.status)}`,
      );
    }

    return this.updateEmailFlowRuns({ id: flowRunId, status: "cancelled" });
  }

  async getFilteredSubscribers(
    filter: CampaignFilter | null,
    storeId?: string,
  ) {
    if (!storeId) {
      // Hard isolation: never resolve a cross-store audience.
      return [];
    }
    const allSubscribers = await this.listEmailSubscribers({
      subscribed: true,
      store_id: storeId,
    });
    if (!filter || Object.keys(filter).length === 0) {
      return allSubscribers;
    }

    const includeSegmentIds = filter.segment_ids ?? [];
    const excludeSegmentIds = filter.exclude_segment_ids ?? [];
    const includeListIds = filter.list_ids ?? [];
    const excludeListIds = filter.exclude_list_ids ?? [];
    for (const segmentId of new Set([
      ...includeSegmentIds,
      ...excludeSegmentIds,
    ])) {
      await this.refreshEmailSegmentMembers(segmentId);
    }
    const segmentIds = [...includeSegmentIds, ...excludeSegmentIds];
    const segmentRows =
      segmentIds.length > 0
        ? await this.db
            .select()
            .from(emailSegmentMembers)
            .where(inArray(emailSegmentMembers.segmentId, segmentIds))
        : [];
    const includedSubscribers = new Set(
      segmentRows
        .filter((row) => includeSegmentIds.includes(row.segmentId))
        .map((row) => row.subscriberId),
    );
    const excludedSubscribers = new Set(
      segmentRows
        .filter((row) => excludeSegmentIds.includes(row.segmentId))
        .map((row) => row.subscriberId),
    );
    const listIds = [...includeListIds, ...excludeListIds];
    const listRows =
      listIds.length > 0
        ? await this.db
            .select()
            .from(emailListMembers)
            .where(inArray(emailListMembers.listId, listIds))
        : [];
    const includedByList = new Set(
      listRows
        .filter((row) => includeListIds.includes(row.listId))
        .map((row) => row.subscriberId),
    );
    const excludedByList = new Set(
      listRows
        .filter((row) => excludeListIds.includes(row.listId))
        .map((row) => row.subscriberId),
    );

    return allSubscribers.filter((subscriber) => {
      const properties =
        (subscriber.properties as SubscriberProperties | null) ?? {};
      const tags = properties.tags ?? [];

      if (
        filter.tags &&
        filter.tags.length > 0 &&
        !filter.tags.some((tag) => tags.includes(tag))
      ) {
        return false;
      }

      if (
        filter.exclude_tags &&
        filter.exclude_tags.length > 0 &&
        filter.exclude_tags.some((tag) => tags.includes(tag))
      ) {
        return false;
      }

      if (
        includeSegmentIds.length > 0 &&
        !includedSubscribers.has(String(subscriber.id))
      ) {
        return false;
      }
      if (excludedSubscribers.has(String(subscriber.id))) {
        return false;
      }

      if (
        includeListIds.length > 0 &&
        !includedByList.has(String(subscriber.id))
      ) {
        return false;
      }
      if (excludedByList.has(String(subscriber.id))) {
        return false;
      }

      return true;
    });
  }

  async previewCampaignAudience(
    filter: CampaignFilter | null,
    storeId?: string,
  ) {
    const subscribers = await this.getFilteredSubscribers(filter, storeId);
    return { count: subscribers.length };
  }

  async listDistinctCommerceEventTypes() {
    return this.db
      .select({
        count: sql<number>`count(*)::int`,
        event_type: commerceEvents.eventType,
      })
      .from(commerceEvents)
      .groupBy(commerceEvents.eventType)
      .orderBy(sql`count(*) desc`);
  }

  async getFlowAnalytics(flowId: string) {
    // Coalesce null template_id on open/click from sibling sent/delivered rows
    // on the same flow_run — otherwise step_metrics drop those engagement events.
    const analyticsRows = await this.db.execute<{
      count: number;
      event_type: string;
      template_id: string | null;
    }>(sql`
      with enriched as (
        select
          e.event_type::text as event_type,
          coalesce(e.message_id, e.id) as msg_key,
          coalesce(
            e.template_id,
            (
              select s.template_id
              from email_event s
              where s.deleted_at is null
                and s.flow_run_id = e.flow_run_id
                and s.template_id is not null
                and (
                  s.message_id is not distinct from e.message_id
                  or e.message_id is null
                )
              order by case when s.event_type = 'sent' then 0 else 1 end,
                s.created_at asc
              limit 1
            )
          ) as template_id
        from email_event e
        inner join email_flow_run r on r.id = e.flow_run_id
        where e.deleted_at is null
          and r.deleted_at is null
          and r.flow_id = ${flowId}
          and ${humanEngagementSql("e")}
      )
      -- Unique per delivered message (Klaviyo-style unique opens/clicks).
      -- First-party pixel/redirect and Resend webhooks can both report the
      -- same open, and a click always implies an open.
      select
        template_id,
        event_type,
        count(distinct msg_key)::int as count
      from (
        select template_id, event_type, msg_key from enriched
        union all
        select template_id, 'opened' as event_type, msg_key
        from enriched
        where event_type = 'clicked'
      ) counted
      where template_id is not null
      group by template_id, event_type
    `);

    const stepMetrics: Record<
      string,
      {
        sent: number;
        delivered: number;
        opened: number;
        clicked: number;
        skipped: number;
        open_rate: number;
        click_rate: number;
      }
    > = {};

    for (const row of rowsFromExecute<{
      count: number;
      event_type: string;
      template_id: string | null;
    }>(analyticsRows)) {
      if (!row.template_id) continue;
      const metrics = stepMetrics[row.template_id] ?? {
        clicked: 0,
        click_rate: 0,
        delivered: 0,
        opened: 0,
        open_rate: 0,
        sent: 0,
        skipped: 0,
      };

      if (
        row.event_type === "sent" ||
        row.event_type === "delivered" ||
        row.event_type === "opened" ||
        row.event_type === "clicked" ||
        row.event_type === "skipped"
      ) {
        metrics[
          row.event_type as
            "sent" | "delivered" | "opened" | "clicked" | "skipped"
        ] = Number(row.count ?? 0);
      }

      stepMetrics[row.template_id] = metrics;
    }

    for (const metrics of Object.values(stepMetrics)) {
      metrics.open_rate =
        metrics.sent > 0
          ? Math.round((metrics.opened / metrics.sent) * 100)
          : 0;
      metrics.click_rate =
        metrics.sent > 0
          ? Math.round((metrics.clicked / metrics.sent) * 100)
          : 0;
    }

    const attributed = await this.db.execute<{
      orders: number;
      revenue: number;
    }>(sql`
      select
        count(*)::int as orders,
        coalesce(sum(a.revenue), 0)::float as revenue
      from email_attribution a
      inner join email_flow f on f.id = a.flow_id and f.store_id = a.store_id
      where a.flow_id = ${flowId}
        and a.campaign_id is null
    `);
    // Revenue per email step (keyed like step_metrics, by template id).
    const stepRevenue = rowsFromExecute<{
      orders: number;
      revenue: number;
      template_id: string | null;
    }>(
      await this.db.execute(sql`
        select
          a.template_id,
          count(*)::int as orders,
          coalesce(sum(a.revenue), 0)::float as revenue
        from email_attribution a
        inner join email_flow f on f.id = a.flow_id and f.store_id = a.store_id
        where a.flow_id = ${flowId}
          and a.campaign_id is null
          and a.template_id is not null
        group by a.template_id
      `),
    );
    for (const row of stepRevenue) {
      const key = String(row.template_id);
      const metrics = (stepMetrics[key] ??= {
        clicked: 0,
        click_rate: 0,
        delivered: 0,
        opened: 0,
        open_rate: 0,
        sent: 0,
        skipped: 0,
      }) as (typeof stepMetrics)[string] & {
        attributed_orders?: number;
        attributed_revenue?: number;
      };
      metrics.attributed_orders = Number(row.orders ?? 0);
      metrics.attributed_revenue =
        Math.round(Number(row.revenue ?? 0) * 100) / 100;
    }
    const attrRows = rowsFromExecute<{ orders: number; revenue: number }>(
      attributed,
    );

    return {
      attributed_orders: Number(attrRows[0]?.orders ?? 0),
      attributed_revenue: Number(attrRows[0]?.revenue ?? 0),
      step_metrics: stepMetrics,
    };
  }

  async getCampaignAnalytics(campaignId: string) {
    // Unique per delivered message; a click also counts as an open.
    const rows = rowsFromExecute<{ count: number; eventType: string }>(
      await this.db.execute(sql`
        select event_type as "eventType", count(distinct msg_key)::int as count
        from (
          select e.event_type::text as event_type,
            coalesce(e.message_id, e.id) as msg_key
          from email_event e
          where e.deleted_at is null
            and ${humanEngagementSql("e")}
            and (
              e.campaign_id = ${campaignId}
              or e.metadata->>'campaign_id' = ${campaignId}
            )
          union all
          select 'opened', coalesce(e.message_id, e.id)
          from email_event e
          where e.deleted_at is null
            and e.event_type = 'clicked'
            and ${humanEngagementSql("e")}
            and (
              e.campaign_id = ${campaignId}
              or e.metadata->>'campaign_id' = ${campaignId}
            )
        ) counted
        group by event_type
      `),
    );

    const analytics = {
      attributed_orders: 0,
      attributed_revenue: 0,
      bounced: 0,
      clicked: 0,
      click_rate: 0,
      delivered: 0,
      opened: 0,
      open_rate: 0,
      sent: 0,
    };

    for (const row of rows) {
      if (
        row.eventType === "sent" ||
        row.eventType === "delivered" ||
        row.eventType === "opened" ||
        row.eventType === "clicked"
      ) {
        analytics[row.eventType] = Number(row.count ?? 0);
      } else if (row.eventType === "bounced") {
        analytics.bounced = Number(row.count ?? 0);
      }
    }

    analytics.open_rate =
      analytics.sent > 0
        ? Math.round((analytics.opened / analytics.sent) * 100)
        : 0;
    analytics.click_rate =
      analytics.sent > 0
        ? Math.round((analytics.clicked / analytics.sent) * 100)
        : 0;

    const attributed = await this.db.execute<{
      orders: number;
      revenue: number;
    }>(sql`
      select
        count(*)::int as orders,
        coalesce(sum(revenue), 0)::float as revenue
      from email_attribution
      where campaign_id = ${campaignId}
    `);
    const attrRows = rowsFromExecute<{ orders: number; revenue: number }>(
      attributed,
    );
    analytics.attributed_orders = Number(attrRows[0]?.orders ?? 0);
    analytics.attributed_revenue = Number(attrRows[0]?.revenue ?? 0);

    return analytics;
  }

  /**
   * Per-recipient send/open/click history for a flow (optionally one template step).
   */
  async listFlowDeliveryHistory(
    flowId: string,
    options: { limit?: number; offset?: number; templateId?: string } = {},
  ) {
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const offset = Math.max(options.offset ?? 0, 0);

    const result = await this.db.execute(sql`
      with enriched as (
        select
          e.subscriber_email,
          coalesce(
            e.template_id,
            (
              select s.template_id
              from email_event s
              where s.deleted_at is null
                and s.flow_run_id = e.flow_run_id
                and s.template_id is not null
              order by case when s.event_type = 'sent' then 0 else 1 end,
                s.created_at asc
              limit 1
            )
          ) as template_id,
          coalesce(e.message_id, e.metadata->>'idempotency_key', e.id) as delivery_key,
          e.event_type,
          e.created_at
        from email_event e
        inner join email_flow_run r on r.id = e.flow_run_id
        where e.deleted_at is null
          and r.deleted_at is null
          and r.flow_id = ${flowId}
          and ${humanEngagementSql("e")}
      ),
      deliveries as (
        select
          subscriber_email,
          template_id,
          delivery_key,
          min(created_at) filter (where event_type = 'sent') as sent_at,
          min(created_at) filter (where event_type = 'delivered') as delivered_at,
          min(created_at) filter (where event_type = 'opened') as opened_at,
          min(created_at) filter (where event_type = 'clicked') as clicked_at,
          bool_or(event_type = 'bounced') as bounced,
          bool_or(event_type = 'skipped') as skipped
        from enriched
        where true
          ${
            options.templateId
              ? sql`and template_id = ${options.templateId}`
              : sql``
          }
        group by 1, 2, 3
      )
      select
        subscriber_email,
        template_id,
        delivery_key,
        sent_at,
        delivered_at,
        opened_at,
        clicked_at,
        bounced,
        skipped,
        case
          when clicked_at is not null then 'clicked'
          when opened_at is not null then 'opened'
          when bounced then 'bounced'
          when skipped and sent_at is null then 'skipped'
          when delivered_at is not null then 'delivered'
          when sent_at is not null then 'sent'
          else 'unknown'
        end as status,
        count(*) over()::int as total
      from deliveries
      order by coalesce(sent_at, delivered_at, opened_at) desc nulls last
      limit ${limit}
      offset ${offset}
    `);

    const rows = rowsFromExecute<{
      bounced: boolean;
      clicked_at: Date | string | null;
      delivered_at: Date | string | null;
      delivery_key: string;
      opened_at: Date | string | null;
      sent_at: Date | string | null;
      skipped: boolean;
      status: string;
      subscriber_email: string;
      template_id: string | null;
      total: number;
    }>(result);

    return {
      recipients: rows.map((row) => ({
        bounced: Boolean(row.bounced),
        clicked_at: row.clicked_at
          ? new Date(row.clicked_at).toISOString()
          : null,
        delivered_at: row.delivered_at
          ? new Date(row.delivered_at).toISOString()
          : null,
        delivery_key: row.delivery_key,
        opened_at: row.opened_at ? new Date(row.opened_at).toISOString() : null,
        sent_at: row.sent_at ? new Date(row.sent_at).toISOString() : null,
        skipped: Boolean(row.skipped),
        status: row.status,
        subscriber_email: row.subscriber_email,
        template_id: row.template_id,
      })),
      total: Number(rows[0]?.total ?? 0),
    };
  }

  /**
   * Per-recipient send/open/click history for a campaign.
   * Prefers email_event engagement; falls back to campaign_recipient queue rows
   * that have not produced events yet.
   */
  async listCampaignDeliveryHistory(
    campaignId: string,
    options: { limit?: number; offset?: number } = {},
  ) {
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const offset = Math.max(options.offset ?? 0, 0);

    const result = await this.db.execute(sql`
      with event_rows as (
        select
          lower(e.subscriber_email) as email,
          max(e.subscriber_email) as subscriber_email,
          coalesce(
            max(e.message_id),
            max(e.metadata->>'idempotency_key'),
            min(e.id)
          ) as delivery_key,
          min(e.created_at) filter (where e.event_type = 'sent') as sent_at,
          min(e.created_at) filter (where e.event_type = 'delivered') as delivered_at,
          min(e.created_at) filter (where e.event_type = 'opened') as opened_at,
          min(e.created_at) filter (where e.event_type = 'clicked') as clicked_at,
          bool_or(e.event_type = 'bounced') as bounced,
          bool_or(e.event_type = 'skipped') as skipped,
          null::text as recipient_state,
          null::text as last_error
        from email_event e
        where e.deleted_at is null
          and ${humanEngagementSql("e")}
          and (
            e.campaign_id = ${campaignId}
            or e.metadata->>'campaign_id' = ${campaignId}
          )
        group by 1
      ),
      recipient_only as (
        select
          lower(r.email) as email,
          r.email as subscriber_email,
          r.delivery_key,
          null::timestamptz as sent_at,
          null::timestamptz as delivered_at,
          null::timestamptz as opened_at,
          null::timestamptz as clicked_at,
          false as bounced,
          false as skipped,
          r.state as recipient_state,
          r.last_error
        from email_campaign_recipient r
        where r.campaign_id = ${campaignId}
          and not exists (
            select 1 from event_rows e where e.email = lower(r.email)
          )
      ),
      merged as (
        select * from event_rows
        union all
        select * from recipient_only
      )
      select
        subscriber_email,
        delivery_key,
        sent_at,
        delivered_at,
        opened_at,
        clicked_at,
        bounced,
        skipped,
        recipient_state,
        last_error,
        case
          when clicked_at is not null then 'clicked'
          when opened_at is not null then 'opened'
          when bounced then 'bounced'
          when skipped and sent_at is null then 'skipped'
          when delivered_at is not null then 'delivered'
          when sent_at is not null then 'sent'
          when recipient_state is not null then recipient_state
          else 'unknown'
        end as status,
        count(*) over()::int as total
      from merged
      order by coalesce(sent_at, delivered_at, opened_at) desc nulls last
      limit ${limit}
      offset ${offset}
    `);

    const rows = rowsFromExecute<{
      bounced: boolean;
      clicked_at: Date | string | null;
      delivered_at: Date | string | null;
      delivery_key: string | null;
      last_error: string | null;
      opened_at: Date | string | null;
      recipient_state: string | null;
      sent_at: Date | string | null;
      skipped: boolean;
      status: string;
      subscriber_email: string;
      total: number;
    }>(result);

    return {
      recipients: rows.map((row) => ({
        bounced: Boolean(row.bounced),
        clicked_at: row.clicked_at
          ? new Date(row.clicked_at).toISOString()
          : null,
        delivered_at: row.delivered_at
          ? new Date(row.delivered_at).toISOString()
          : null,
        delivery_key: row.delivery_key,
        last_error: row.last_error,
        opened_at: row.opened_at ? new Date(row.opened_at).toISOString() : null,
        recipient_state: row.recipient_state,
        sent_at: row.sent_at ? new Date(row.sent_at).toISOString() : null,
        skipped: Boolean(row.skipped),
        status: row.status,
        subscriber_email: row.subscriber_email,
      })),
      total: Number(rows[0]?.total ?? 0),
    };
  }

  /**
   * Recompute order_count / total_spent / last_order_at on subscribers from
   * Shopify order objects. Used after sync and for one-shot backfills.
   */
  async recomputeSubscriberSpend(options: { email?: string; storeId: string }) {
    // Hard isolation: order stats are always computed from ONE shop's orders and
    // written only to that store's subscribers. Unscoped calls used to merge
    // NZ/AU/Matchá orders onto every store's profile for the same email.
    const storeId = requireMessagingStoreId(
      { store_id: options?.storeId },
      "subscriber spend",
    );
    const shopDomain = (await storeRow(storeId)).shop_domain ?? null;
    if (!shopDomain) {
      return { ok: true, skipped: "store has no shop domain" };
    }
    const emailFilter = options.email
      ? sql`and lower(payload->>'email') = ${normalizeEmail(options.email)}`
      : sql``;
    const customerEmailFilter = options.email
      ? sql`and lower(payload->'defaultEmailAddress'->>'emailAddress') = ${normalizeEmail(options.email)}`
      : sql``;
    const subscriberEmailFilter = options.email
      ? sql`and lower(s.email) = ${normalizeEmail(options.email)}`
      : sql``;
    // A single-order refresh may run before the customer object is updated, so
    // it never lowers stored values. A full-store recompute is authoritative
    // (Shopify customer totals + synced orders) and replaces them, which also
    // heals values that were previously leaked from another store.
    const fullRecompute = !options.email;
    const statsSource = sql`
      with order_stats as (
        select
          lower(payload->>'email') as email,
          count(*)::int as order_count,
          coalesce(sum((payload->'currentTotalPriceSet'->'shopMoney'->>'amount')::numeric), 0) as total_spent,
          max(payload->>'createdAt') as last_order_at,
          max(payload->'currentTotalPriceSet'->'shopMoney'->>'currencyCode') as currency
        from shopify_object
        where kind = 'order'
          and shop_domain = ${shopDomain}
          and payload->>'email' is not null
          and payload->>'email' <> ''
          and payload->>'cancelledAt' is null
          ${emailFilter}
        group by 1
      ),
      customer_last as (
        select
          lower(payload->'defaultEmailAddress'->>'emailAddress') as email,
          payload->'lastOrder'->>'createdAt' as last_order_at,
          nullif(payload->>'numberOfOrders', '')::int as order_count,
          nullif(payload->'amountSpent'->>'amount', '')::float as total_spent,
          payload->'amountSpent'->>'currencyCode' as currency
        from shopify_object
        where kind = 'customer'
          and shop_domain = ${shopDomain}
          and payload->'defaultEmailAddress'->>'emailAddress' is not null
          ${customerEmailFilter}
      ),
      merged as (
        select
          coalesce(o.email, c.email) as email,
          -- Prefer the richer signal: synced orders may be a recent window only.
          greatest(
            coalesce(o.order_count, 0),
            coalesce(c.order_count, 0)
          ) as order_count,
          greatest(
            coalesce(o.total_spent::float, 0),
            coalesce(c.total_spent, 0)
          ) as total_spent,
          case
            when o.last_order_at is null then c.last_order_at
            when c.last_order_at is null then o.last_order_at
            when o.last_order_at::timestamptz >= c.last_order_at::timestamptz
              then o.last_order_at
            else c.last_order_at
          end as last_order_at,
          coalesce(o.currency, c.currency) as currency
        from order_stats o
        full outer join customer_last c on o.email = c.email
        where coalesce(o.email, c.email) is not null
      )`;
    if (fullRecompute) {
      await this.db.execute(sql`
        ${statsSource}
        update email_subscriber s
        set
          properties = (
            coalesce(s.properties, '{}'::jsonb)
              - 'order_count' - 'total_spent' - 'last_order_at' - 'currency'
          ) || jsonb_strip_nulls(jsonb_build_object(
            'order_count', m.order_count,
            'total_spent', m.total_spent,
            'last_order_at', m.last_order_at,
            'currency', coalesce(m.currency, s.properties->>'currency')
          )),
          updated_at = now()
        from merged m
        where s.deleted_at is null
          and s.store_id = ${storeId}
          and lower(s.email) = m.email
      `);
      // Heal profiles that only carry order stats because another store's
      // orders were merged onto them: no customer/order for this email in this
      // shop, but there is one in a different shop.
      await this.db.execute(sql`
        with local_emails as (
          select distinct lower(coalesce(
            payload->'defaultEmailAddress'->>'emailAddress',
            payload->>'email'
          )) as email
          from shopify_object
          where shop_domain = ${shopDomain}
            and kind in ('customer', 'order')
        ),
        foreign_emails as (
          select distinct lower(coalesce(
            payload->'defaultEmailAddress'->>'emailAddress',
            payload->>'email'
          )) as email
          from shopify_object
          where shop_domain <> ${shopDomain}
            and kind in ('customer', 'order')
        )
        update email_subscriber s
        set
          properties = s.properties
            - 'order_count' - 'total_spent' - 'last_order_at' - 'currency',
          updated_at = now()
        where s.deleted_at is null
          and s.store_id = ${storeId}
          and (
            s.properties ? 'order_count'
            or s.properties ? 'total_spent'
            or s.properties ? 'last_order_at'
          )
          and lower(s.email) in (select email from foreign_emails where email is not null)
          and lower(s.email) not in (select email from local_emails where email is not null)
      `);
      return { ok: true };
    }
    await this.db.execute(sql`
      ${statsSource}
      update email_subscriber s
      set
        properties = coalesce(s.properties, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
          'order_count', greatest(
            coalesce(m.order_count, 0),
            coalesce((s.properties->>'order_count')::int, 0)
          ),
          'total_spent', greatest(
            coalesce(m.total_spent, 0),
            coalesce((s.properties->>'total_spent')::float, 0)
          ),
          'last_order_at', coalesce(
            m.last_order_at,
            s.properties->>'last_order_at'
          ),
          'currency', coalesce(m.currency, s.properties->>'currency')
        )),
        updated_at = now()
      from merged m
      where s.deleted_at is null
        and s.store_id = ${storeId}
        and lower(s.email) = m.email
        ${subscriberEmailFilter}
    `);
    return { ok: true };
  }

  /**
   * Materialize email engagement timestamps onto subscribers (store-scoped).
   * Powers Klaviyo-style Engaged / Unengaged segments.
   */
  async recomputeSubscriberEngagement(options: { storeId: string }) {
    const storeId = requireMessagingStoreId(
      { store_id: options.storeId },
      "subscriber engagement",
    );
    await this.db.execute(sql`
      with engagement as (
        select
          lower(e.subscriber_email) as email,
          -- A click proves an open (images may be blocked).
          max(e.created_at) filter (
            where e.event_type::text in ('opened', 'clicked')
          ) as last_open_at,
          max(e.created_at) filter (where e.event_type::text = 'clicked') as last_click_at,
          max(e.created_at) filter (
            where e.event_type::text in ('opened', 'clicked')
          ) as last_engaged_at,
          count(*) filter (
            where e.event_type::text in ('sent', 'delivered')
          )::int as emails_received_count
        from email_event e
        where e.deleted_at is null
          and ${humanEngagementSql("e")}
          and (
            e.metadata->>'store_id' = ${storeId}
            or e.subscriber_email in (
              select email from email_subscriber
              where store_id = ${storeId} and deleted_at is null
            )
          )
        group by 1
      )
      update email_subscriber s
      set
        properties = coalesce(s.properties, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
          'last_open_at', e.last_open_at,
          'last_click_at', e.last_click_at,
          'last_engaged_at', e.last_engaged_at,
          'emails_received_count', e.emails_received_count,
          -- Never engaged but received mail → treat as very stale for Unengaged rules.
          'days_since_last_engaged', case
            when e.last_engaged_at is not null then
              greatest(0, floor(extract(epoch from (now() - e.last_engaged_at)) / 86400))
            when e.emails_received_count > 0 then 9999
            else null
          end
        )),
        updated_at = now()
      from engagement e
      where s.deleted_at is null
        and s.store_id = ${storeId}
        and lower(s.email) = e.email
    `);
    return { ok: true };
  }

  /**
   * Emit customer.inactive for buyers whose last order is older than
   * `inactiveAfterDays` (Matchá / consumable win-back entry). Hard-scoped.
   */
  async scanInactiveBuyersForWinback(options: {
    inactiveAfterDays: number;
    storeId: string;
    limit?: number;
  }) {
    const storeId = requireMessagingStoreId(
      { store_id: options.storeId },
      "inactive buyer scan",
    );
    const days = Math.max(1, Math.floor(options.inactiveAfterDays));
    const limit = Math.min(Math.max(options.limit ?? 200, 1), 2000);
    const store = await storeRow(storeId);
    const result = await this.db.execute(sql`
      select s.email, s.properties
      from email_subscriber s
      where s.deleted_at is null
        and s.store_id = ${storeId}
        and s.subscribed = true
        and coalesce((s.properties->>'order_count')::numeric, 0) > 0
        and s.properties->>'last_order_at' is not null
        and (s.properties->>'last_order_at')::timestamptz
          <= now() - make_interval(days => ${days})
      order by (s.properties->>'last_order_at')::timestamptz asc
      limit ${limit}
    `);
    const buyers = rowsFromExecute<{
      email: string;
      properties: AnyRecord | null;
    }>(result);
    const results: FlowTriggerResult[] = [];
    for (const row of buyers) {
      const props = row.properties ?? {};
      const lastOrderAt = new Date(String(props.last_order_at));
      const daysSince = Number.isNaN(lastOrderAt.getTime())
        ? days
        : (Date.now() - lastOrderAt.getTime()) / (24 * 60 * 60 * 1000);
      const triggered = await this.triggerFlowsForEvent(
        "customer.inactive",
        String(row.email),
        {
          store_id: storeId,
          shop_domain: store.shop_domain,
          shopify_shop: store.shop_domain,
          occurred_at: new Date().toISOString(),
          customer: {
            days_since_last_order: Math.floor(daysSince),
            orders_count: Number(props.order_count ?? 0),
            total_spent: Number(props.total_spent ?? 0),
          },
          "customer.days_since_last_order": Math.floor(daysSince),
          "customer.orders_count": Number(props.order_count ?? 0),
        },
        "marketing",
        `inactive:${storeId}:${normalizeEmail(String(row.email))}:${days}`,
      );
      results.push(...triggered);
    }
    return {
      scanned: buyers.length,
      triggered: results.filter((r) => !r.skipped).length,
      skipped: results.filter((r) => r.skipped).length,
      results,
    };
  }

  /**
   * Queue long-unengaged subscribers into the sunset flow (store-scoped).
   * Marks `ermes:sunset_queue` so a later pass can suppress non-responders.
   */
  async scanSunsetCandidates(options: {
    storeId: string;
    unengagedDays?: number;
    minEmailsReceived?: number;
    limit?: number;
  }) {
    const storeId = requireMessagingStoreId(
      { store_id: options.storeId },
      "sunset scan",
    );
    const days = Math.max(90, Math.floor(options.unengagedDays ?? 180));
    const minEmails = Math.max(3, Math.floor(options.minEmailsReceived ?? 5));
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 1000);
    const store = await storeRow(storeId);
    const result = await this.db.execute(sql`
      select s.id, s.email, s.properties
      from email_subscriber s
      where s.deleted_at is null
        and s.store_id = ${storeId}
        and s.subscribed = true
        and coalesce((s.properties->>'emails_received_count')::int, 0) >= ${minEmails}
        and coalesce((s.properties->>'days_since_last_engaged')::int, 9999) > ${days}
        and coalesce(s.subscribed_at, s.created_at) <= now() - make_interval(days => ${days})
        and not coalesce(s.properties->'tags', '[]'::jsonb) ? 'ermes:sunset_queue'
        and not coalesce(s.properties->'tags', '[]'::jsonb) ? 'ermes:suppressed_sunset'
      order by coalesce((s.properties->>'days_since_last_engaged')::int, 9999) desc
      limit ${limit}
    `);
    const rows = rowsFromExecute<{
      id: string;
      email: string;
      properties: AnyRecord | null;
    }>(result);
    const results: FlowTriggerResult[] = [];
    for (const row of rows) {
      const props = row.properties ?? {};
      const tags = Array.isArray(props.tags) ? [...props.tags] : [];
      if (!tags.includes("ermes:sunset_queue")) tags.push("ermes:sunset_queue");
      await this.updateEmailSubscribers({
        id: row.id,
        properties: {
          ...props,
          tags,
          sunset_queued_at: new Date().toISOString(),
        },
      });
      const triggered = await this.triggerFlowsForEvent(
        "customer.sunset",
        String(row.email),
        {
          store_id: storeId,
          shop_domain: store.shop_domain,
          shopify_shop: store.shop_domain,
          occurred_at: new Date().toISOString(),
          customer: {
            days_since_last_engaged: Number(
              props.days_since_last_engaged ?? days,
            ),
          },
        },
        "marketing",
        `sunset:${storeId}:${normalizeEmail(String(row.email))}`,
      );
      results.push(...triggered);
    }
    return {
      scanned: rows.length,
      triggered: results.filter((r) => !r.skipped).length,
      skipped: results.filter((r) => r.skipped).length,
    };
  }

  /**
   * Suppress sunset non-responders after the grace window (store-scoped).
   */
  async completeSunsetSuppressions(options: {
    storeId: string;
    graceDays?: number;
    limit?: number;
  }) {
    const storeId = requireMessagingStoreId(
      { store_id: options.storeId },
      "sunset suppression",
    );
    const grace = Math.max(7, Math.floor(options.graceDays ?? 14));
    const limit = Math.min(Math.max(options.limit ?? 200, 1), 1000);
    const result = await this.db.execute(sql`
      select s.id, s.email, s.properties
      from email_subscriber s
      where s.deleted_at is null
        and s.store_id = ${storeId}
        and s.subscribed = true
        and coalesce(s.properties->'tags', '[]'::jsonb) ? 'ermes:sunset_queue'
        and not coalesce(s.properties->'tags', '[]'::jsonb) ? 'ermes:suppressed_sunset'
        and (s.properties->>'sunset_queued_at')::timestamptz
          <= now() - make_interval(days => ${grace})
        and (
          s.properties->>'last_engaged_at' is null
          or (s.properties->>'last_engaged_at')::timestamptz
            < (s.properties->>'sunset_queued_at')::timestamptz
        )
      limit ${limit}
    `);
    const rows = rowsFromExecute<{
      id: string;
      email: string;
      properties: AnyRecord | null;
    }>(result);
    let suppressed = 0;
    for (const row of rows) {
      const props = row.properties ?? {};
      const tags = Array.isArray(props.tags)
        ? props.tags.filter((tag) => tag !== "ermes:sunset_queue")
        : [];
      tags.push("ermes:suppressed_sunset");
      await this.recordSuppression(
        String(row.email),
        "manual",
        "sunset-nonresponse",
        storeId,
      );
      await this.updateEmailSubscribers({
        id: row.id,
        properties: { ...props, tags },
      });
      suppressed += 1;
    }
    return { scanned: rows.length, suppressed };
  }

  /**
   * Store sales + email revenue attribution (last human click within
   * ATTRIBUTION_WINDOW_DAYS, same store only; opens never count).
   */
  async getSalesAnalytics(input: {
    attributionWindowDays?: number;
    from: Date;
    persistAttribution?: boolean;
    storeId?: string;
    to: Date;
  }) {
    // Hard isolation: never aggregate across stores when scope is missing.
    const storeId = input.storeId;
    const shopDomain = storeId
      ? ((await storeRow(storeId)).shop_domain ?? null)
      : null;
    const emptySales = {
      attribution: {
        attributed_orders: 0,
        attributed_revenue: 0,
        by_campaign: [] as Array<{
          campaign_id: string;
          orders: number;
          revenue: number;
        }>,
        by_flow: [] as Array<{
          flow_id: string;
          orders: number;
          revenue: number;
        }>,
        model: ATTRIBUTION_MODEL,
        window_days: ATTRIBUTION_WINDOW_DAYS,
      },
      currency: "NZD",
      lifetime: {
        avg_spent: 0,
        buyers_with_spend: 0,
        max_spent: 0,
      },
      range: {
        from: input.from.toISOString(),
        to: input.to.toISOString(),
      },
      top_customers: [] as Array<{ email: string; spent: number }>,
      totals: {
        aov: 0,
        buyers: 0,
        orders: 0,
        revenue: 0,
      },
    };
    if (!storeId || !shopDomain) {
      return emptySales;
    }
    const orders = await this.db.execute<{
      amount: string;
      created_at: string;
      currency: string | null;
      email: string | null;
      order_id: string;
      order_name: string | null;
    }>(sql`
      select
        external_id as order_id,
        payload->>'name' as order_name,
        payload->>'email' as email,
        payload->>'createdAt' as created_at,
        payload->'currentTotalPriceSet'->'shopMoney'->>'amount' as amount,
        payload->'currentTotalPriceSet'->'shopMoney'->>'currencyCode' as currency
      from shopify_object
      where kind = 'order'
        and shop_domain = ${shopDomain}
        and payload->>'cancelledAt' is null
        and coalesce(payload->>'test', 'false') <> 'true'
        and (payload->>'createdAt')::timestamptz >= ${input.from.toISOString()}
        and (payload->>'createdAt')::timestamptz < ${input.to.toISOString()}
      order by (payload->>'createdAt')::timestamptz desc
    `);
    const orderRows = rowsFromExecute<{
      amount: string;
      created_at: string;
      currency: string | null;
      email: string | null;
      order_id: string;
      order_name: string | null;
    }>(orders);

    let revenue = 0;
    let orderCount = 0;
    const buyers = new Set<string>();
    const spendByEmail = new Map<string, number>();
    for (const row of orderRows) {
      const amount = Number(row.amount || 0);
      if (!Number.isFinite(amount)) continue;
      orderCount += 1;
      revenue += amount;
      const email = row.email ? normalizeEmail(row.email) : "";
      if (email) {
        buyers.add(email);
        spendByEmail.set(email, (spendByEmail.get(email) || 0) + amount);
      }
    }

    const topCustomers = [...spendByEmail.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([email, spent]) => ({
        email,
        spent: Math.round(spent * 100) / 100,
      }));

    // Revenue attribution: last HUMAN click within the window, same store
    // only. Materialized in email_attribution (see attribution.ts).
    if (input.persistAttribution) {
      await attributeStoreOrders({
        since: new Date(input.from.getTime()),
        storeId,
      });
    }
    const attributed = await attributionTotalsBySource({
      from: input.from,
      storeId,
      to: input.to,
    });

    const lifetime = await this.db.execute<{
      avg_spent: number;
      buyers: number;
      max_spent: number;
    }>(sql`
      select
        count(*)::int as buyers,
        coalesce(avg((properties->>'total_spent')::numeric), 0)::float as avg_spent,
        coalesce(max((properties->>'total_spent')::numeric), 0)::float as max_spent
      from email_subscriber
      where deleted_at is null
        and properties ? 'total_spent'
        ${storeId ? sql`and store_id = ${storeId}` : sql``}
    `);
    const lifetimeRows = rowsFromExecute<{
      avg_spent: number;
      buyers: number;
      max_spent: number;
    }>(lifetime);

    const currency =
      orderRows.find((row) => row.currency)?.currency ||
      (shopDomain.endsWith(".com.au") ? "AUD" : "NZD");

    return {
      attribution: {
        attributed_orders: attributed.attributed_orders,
        attributed_revenue: attributed.attributed_revenue,
        by_campaign: attributed.by_campaign,
        by_flow: attributed.by_flow,
        model: ATTRIBUTION_MODEL,
        window_days: ATTRIBUTION_WINDOW_DAYS,
      },
      currency,
      lifetime: {
        avg_spent:
          Math.round(Number(lifetimeRows[0]?.avg_spent ?? 0) * 100) / 100,
        buyers_with_spend: Number(lifetimeRows[0]?.buyers ?? 0),
        max_spent:
          Math.round(Number(lifetimeRows[0]?.max_spent ?? 0) * 100) / 100,
      },
      range: {
        from: input.from.toISOString(),
        to: input.to.toISOString(),
      },
      top_customers: topCustomers,
      totals: {
        aov: orderCount ? Math.round((revenue / orderCount) * 100) / 100 : 0,
        buyers: buyers.size,
        orders: orderCount,
        revenue: Math.round(revenue * 100) / 100,
      },
    };
  }

  /**
   * List-level campaign/flow performance for Klaviyo-style tables:
   * engagement rates + attributed revenue / revenue per recipient.
   */
  async getPerformanceSummary(input: {
    attributionWindowDays?: number;
    from: Date;
    storeId?: string;
    to: Date;
  }) {
    const sales = await this.getSalesAnalytics(input);
    const revenueByCampaign = new Map(
      sales.attribution.by_campaign.map((row) => [
        row.campaign_id,
        { orders: row.orders, revenue: row.revenue },
      ]),
    );
    const revenueByFlow = new Map(
      sales.attribution.by_flow.map((row) => [
        row.flow_id,
        { orders: row.orders, revenue: row.revenue },
      ]),
    );

    const storeId = input.storeId;
    const campaignEngagement = await this.db.execute<{
      clicked: number;
      id: string;
      opened: number;
      sent: number;
    }>(sql`
      select
        coalesce(
          nullif(e.campaign_id, ''),
          nullif(e.metadata->>'campaign_id', '')
        ) as id,
        count(distinct coalesce(e.message_id, e.id))
          filter (where e.event_type = 'sent')::int as sent,
        count(distinct coalesce(e.message_id, e.id))
          filter (where e.event_type in ('opened', 'clicked'))::int as opened,
        count(distinct coalesce(e.message_id, e.id))
          filter (where e.event_type = 'clicked')::int as clicked
      from email_event e
      inner join email_campaign c
        on c.deleted_at is null
        and (
          c.id = e.campaign_id
          or c.id = e.metadata->>'campaign_id'
        )
      where e.deleted_at is null
        and ${humanEngagementSql("e")}
        and (
          coalesce(e.campaign_id, '') <> ''
          or coalesce(e.metadata->>'campaign_id', '') <> ''
        )
        and e.created_at >= ${input.from.toISOString()}
        and e.created_at < ${input.to.toISOString()}
        ${storeId ? sql`and c.store_id = ${storeId}` : sql`and false`}
      group by 1
    `);
    const campaignRows = rowsFromExecute<{
      clicked: number;
      id: string;
      opened: number;
      sent: number;
    }>(campaignEngagement);

    const flowEngagement = await this.db.execute<{
      clicked: number;
      id: string;
      opened: number;
      sent: number;
    }>(sql`
      select
        r.flow_id as id,
        count(distinct coalesce(e.message_id, e.id))
          filter (where e.event_type = 'sent')::int as sent,
        count(distinct coalesce(e.message_id, e.id))
          filter (where e.event_type in ('opened', 'clicked'))::int as opened,
        count(distinct coalesce(e.message_id, e.id))
          filter (where e.event_type = 'clicked')::int as clicked
      from email_event e
      inner join email_flow_run r on r.id = e.flow_run_id
      inner join email_flow f on f.id = r.flow_id
      where e.deleted_at is null
        and ${humanEngagementSql("e")}
        and r.deleted_at is null
        and f.deleted_at is null
        and e.created_at >= ${input.from.toISOString()}
        and e.created_at < ${input.to.toISOString()}
        ${storeId ? sql`and f.store_id = ${storeId}` : sql`and false`}
      group by 1
    `);
    const flowRows = rowsFromExecute<{
      clicked: number;
      id: string;
      opened: number;
      sent: number;
    }>(flowEngagement);

    const toRate = (count: number, sent: number) =>
      sent > 0 ? Math.round((count / sent) * 1000) / 10 : 0;
    const toRpr = (revenue: number, sent: number) =>
      sent > 0 ? Math.round((revenue / sent) * 100) / 100 : 0;

    const merge = (
      engagement: Array<{
        clicked: number;
        id: string;
        opened: number;
        sent: number;
      }>,
      revenueMap: Map<string, { orders: number; revenue: number }>,
    ) => {
      const ids = new Set<string>([
        ...engagement.map((row) => row.id),
        ...revenueMap.keys(),
      ]);
      return [...ids]
        .filter(Boolean)
        .map((id) => {
          const row = engagement.find((item) => item.id === id);
          const sent = Number(row?.sent ?? 0);
          const opened = Number(row?.opened ?? 0);
          const clicked = Number(row?.clicked ?? 0);
          const attributed = revenueMap.get(id) ?? { orders: 0, revenue: 0 };
          return {
            attributed_orders: attributed.orders,
            attributed_revenue: attributed.revenue,
            click_rate: toRate(clicked, sent),
            clicked,
            id,
            open_rate: toRate(opened, sent),
            opened,
            revenue_per_recipient: toRpr(attributed.revenue, sent),
            sent,
          };
        })
        .sort((a, b) => b.attributed_revenue - a.attributed_revenue);
    };

    return {
      campaigns: merge(campaignRows, revenueByCampaign),
      currency: sales.currency,
      flows: merge(flowRows, revenueByFlow),
      range: sales.range,
      window_days: sales.attribution.window_days,
    };
  }

  async getDeliverabilityAnalytics(input: {
    domainLimit?: number;
    from: Date;
    storeId?: string;
    to: Date;
  }) {
    const storeId = input.storeId;
    // Hard isolation: without a store scope, return empty analytics.
    const storeEventScope = storeId
      ? sql`(
          exists (
            select 1 from email_campaign c
            where c.deleted_at is null
              and c.store_id = ${storeId}
              and (
                c.id = ${emailEvents.campaignId}
                or c.id = ${emailEvents.metadata}->>'campaign_id'
              )
          )
          or exists (
            select 1
            from email_flow_run r
            inner join email_flow f on f.id = r.flow_id
            where r.id = ${emailEvents.flowRunId}
              and f.store_id = ${storeId}
              and r.deleted_at is null
              and f.deleted_at is null
          )
          or exists (
            select 1 from email_subscriber s
            where s.store_id = ${storeId}
              and s.deleted_at is null
              and lower(s.email) = lower(${emailEvents.subscriberEmail})
          )
        )`
      : sql`false`;
    const storeConsentScope = storeId
      ? sql`exists (
          select 1 from email_subscriber s
          where s.store_id = ${storeId}
            and s.deleted_at is null
            and lower(s.email) = lower(${emailConsentEvents.email})
        )`
      : sql`false`;
    const eventConditions = and(
      inArray(emailEvents.eventType, deliverabilityEventTypes),
      gte(emailEvents.createdAt, input.from),
      lt(emailEvents.createdAt, input.to),
      isNull(emailEvents.deletedAt),
      storeEventScope,
    );
    const consentConditions = and(
      eq(emailConsentEvents.action, "unsubscribed"),
      eq(emailConsentEvents.topic, "marketing"),
      gte(emailConsentEvents.occurredAt, input.from),
      lt(emailConsentEvents.occurredAt, input.to),
      storeConsentScope,
    );
    const subscribeConditions = and(
      eq(emailConsentEvents.action, "subscribed"),
      eq(emailConsentEvents.topic, "marketing"),
      gte(emailConsentEvents.occurredAt, input.from),
      lt(emailConsentEvents.occurredAt, input.to),
      storeConsentScope,
    );
    const uniqueMessageCount = sql<number>`
      count(distinct coalesce(${emailEvents.messageId}, ${emailEvents.id}))::int
    `;
    const eventDay = sql<string>`
      to_char(
        date_trunc('day', ${emailEvents.createdAt} at time zone 'UTC'),
        'YYYY-MM-DD'
      )
    `;
    const consentDay = sql<string>`
      to_char(
        date_trunc('day', ${emailConsentEvents.occurredAt} at time zone 'UTC'),
        'YYYY-MM-DD'
      )
    `;
    const eventDomain = sql<string>`
      coalesce(
        nullif(lower(split_part(${emailEvents.subscriberEmail}, '@', 2)), ''),
        'unknown'
      )
    `;
    const consentDomain = sql<string>`
      coalesce(
        nullif(lower(split_part(${emailConsentEvents.email}, '@', 2)), ''),
        'unknown'
      )
    `;
    const provider = sql<string>`
      coalesce(
        nullif(${emailEvents.metadata}->>'provider', ''),
        'resend'
      )
    `;

    const [
      totalEventRows,
      dailyEventRows,
      providerEventRows,
      domainEventRows,
      totalUnsubscribeRows,
      dailyUnsubscribeRows,
      domainUnsubscribeRows,
      dailySubscribeRows,
      totalSubscribeRows,
    ] = await Promise.all([
      this.db
        .select({
          count: uniqueMessageCount,
          eventType: emailEvents.eventType,
        })
        .from(emailEvents)
        .where(eventConditions)
        .groupBy(emailEvents.eventType),
      this.db
        .select({
          count: uniqueMessageCount,
          date: eventDay,
          eventType: emailEvents.eventType,
        })
        .from(emailEvents)
        .where(eventConditions)
        .groupBy(eventDay, emailEvents.eventType),
      this.db
        .select({
          count: uniqueMessageCount,
          eventType: emailEvents.eventType,
          provider,
        })
        .from(emailEvents)
        .where(eventConditions)
        .groupBy(provider, emailEvents.eventType),
      this.db
        .select({
          count: uniqueMessageCount,
          domain: eventDomain,
          eventType: emailEvents.eventType,
        })
        .from(emailEvents)
        .where(eventConditions)
        .groupBy(eventDomain, emailEvents.eventType),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailConsentEvents)
        .where(consentConditions),
      this.db
        .select({
          count: sql<number>`count(*)::int`,
          date: consentDay,
        })
        .from(emailConsentEvents)
        .where(consentConditions)
        .groupBy(consentDay),
      this.db
        .select({
          count: sql<number>`count(*)::int`,
          domain: consentDomain,
        })
        .from(emailConsentEvents)
        .where(consentConditions)
        .groupBy(consentDomain),
      this.db
        .select({
          count: sql<number>`count(*)::int`,
          date: consentDay,
        })
        .from(emailConsentEvents)
        .where(subscribeConditions)
        .groupBy(consentDay),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailConsentEvents)
        .where(subscribeConditions),
    ]);

    const totals = emptyDeliverabilityCounts();
    for (const row of totalEventRows) {
      if (!isDeliverabilityEventType(row.eventType)) continue;
      totals[row.eventType] = Number(row.count ?? 0);
    }
    totals.unsubscribed = Number(totalUnsubscribeRows[0]?.count ?? 0);

    const daily = new Map<string, DeliverabilityCounts>();
    for (const row of dailyEventRows) {
      if (!isDeliverabilityEventType(row.eventType)) continue;
      const counts = daily.get(row.date) ?? emptyDeliverabilityCounts();
      counts[row.eventType] = Number(row.count ?? 0);
      daily.set(row.date, counts);
    }
    for (const row of dailyUnsubscribeRows) {
      const counts = daily.get(row.date) ?? emptyDeliverabilityCounts();
      counts.unsubscribed = Number(row.count ?? 0);
      daily.set(row.date, counts);
    }

    const providers = new Map<string, DeliverabilityCounts>();
    for (const row of providerEventRows) {
      if (!isDeliverabilityEventType(row.eventType)) continue;
      const counts = providers.get(row.provider) ?? emptyDeliverabilityCounts();
      counts[row.eventType] = Number(row.count ?? 0);
      providers.set(row.provider, counts);
    }

    const domains = new Map<string, DeliverabilityCounts>();
    for (const row of domainEventRows) {
      if (!isDeliverabilityEventType(row.eventType)) continue;
      const counts = domains.get(row.domain) ?? emptyDeliverabilityCounts();
      counts[row.eventType] = Number(row.count ?? 0);
      domains.set(row.domain, counts);
    }
    for (const row of domainUnsubscribeRows) {
      const counts = domains.get(row.domain) ?? emptyDeliverabilityCounts();
      counts.unsubscribed = Number(row.count ?? 0);
      domains.set(row.domain, counts);
    }

    const domainLimit = Math.min(100, Math.max(1, input.domainLimit ?? 25));
    const activityCount = (counts: DeliverabilityCounts) =>
      deliverabilityEventTypes.reduce(
        (total, eventType) => total + counts[eventType],
        counts.unsubscribed,
      );

    const audienceByDate = new Map<
      string,
      { subscribed: number; unsubscribed: number }
    >();
    for (const row of dailySubscribeRows) {
      const current = audienceByDate.get(row.date) ?? {
        subscribed: 0,
        unsubscribed: 0,
      };
      current.subscribed = Number(row.count ?? 0);
      audienceByDate.set(row.date, current);
    }
    for (const row of dailyUnsubscribeRows) {
      const current = audienceByDate.get(row.date) ?? {
        subscribed: 0,
        unsubscribed: 0,
      };
      current.unsubscribed = Number(row.count ?? 0);
      audienceByDate.set(row.date, current);
    }
    const subscribedTotal = Number(totalSubscribeRows[0]?.count ?? 0);
    const unsubscribedTotal = Number(totalUnsubscribeRows[0]?.count ?? 0);

    return {
      audience: {
        daily: Array.from(audienceByDate, ([date, counts]) => ({
          date,
          net: counts.subscribed - counts.unsubscribed,
          subscribed: counts.subscribed,
          unsubscribed: counts.unsubscribed,
        })).sort((left, right) => left.date.localeCompare(right.date)),
        totals: {
          net: subscribedTotal - unsubscribedTotal,
          subscribed: subscribedTotal,
          unsubscribed: unsubscribedTotal,
        },
      },
      daily: Array.from(daily, ([date, counts]) => ({
        date,
        ...counts,
      })).sort((left, right) => left.date.localeCompare(right.date)),
      domains: Array.from(domains, ([domain, counts]) => ({
        domain,
        ...withDeliverabilityRates(counts),
      }))
        .sort(
          (left, right) =>
            right.sent - left.sent ||
            activityCount(right) - activityCount(left) ||
            left.domain.localeCompare(right.domain),
        )
        .slice(0, domainLimit),
      providers: Array.from(providers, ([providerName, counts]) => ({
        provider: providerName,
        ...withDeliverabilityRates(counts),
      })).sort(
        (left, right) =>
          right.sent - left.sent || left.provider.localeCompare(right.provider),
      ),
      range: {
        from: input.from.toISOString(),
        time_zone: "UTC",
        to: input.to.toISOString(),
      },
      totals: withDeliverabilityRates(totals),
    };
  }

  async getAllTags(storeId?: string) {
    const result = await this.db.execute<{ tag: string }>(sql`
      select distinct tag
      from email_subscriber,
      lateral jsonb_array_elements_text(coalesce(properties->'tags', '[]'::jsonb)) as tag
      where deleted_at is null
        and subscribed = true
        ${storeId ? sql`and store_id = ${storeId}` : sql``}
      order by 1
    `);
    return rowsFromExecute<{ tag: string }>(result)
      .map((row) => row.tag)
      .filter((tag) => typeof tag === "string" && tag.length > 0);
  }

  async recordSuppression(
    email: string,
    reason: "bounce" | "complaint" | "manual" | "unsubscribe",
    source: string,
    storeId?: string,
  ) {
    const scopedStoreId = requireMessagingStoreId(
      { storeId },
      "message suppression",
    );
    const normalizedEmail = normalizeEmail(email);
    const [suppression] = await this.db
      .insert(messageSuppressions)
      .values({
        active: true,
        email: normalizedEmail,
        reason,
        source,
        storeId: scopedStoreId,
      })
      .onConflictDoUpdate({
        set: {
          active: true,
          source,
        },
        target: [
          messageSuppressions.storeId,
          messageSuppressions.email,
          messageSuppressions.channel,
          messageSuppressions.reason,
        ],
      })
      .returning();

    return toPublicRecord(suppression as AnyRecord);
  }

  async clearSuppression(
    email: string,
    reason: "bounce" | "complaint" | "manual" | "unsubscribe",
    storeId?: string,
  ) {
    const scopedStoreId = requireMessagingStoreId(
      { storeId },
      "clear suppression",
    );
    await this.db
      .update(messageSuppressions)
      .set({ active: false })
      .where(
        and(
          eq(messageSuppressions.storeId, scopedStoreId),
          eq(messageSuppressions.email, normalizeEmail(email)),
          eq(messageSuppressions.reason, reason),
          eq(messageSuppressions.active, true),
        ),
      );
  }

  async listMessageSuppressions(filter: AnyRecord = {}) {
    const normalized = normalizeRecord(filter);
    const storeId =
      typeof normalized.store_id === "string"
        ? normalized.store_id
        : typeof normalized.storeId === "string"
          ? normalized.storeId
          : undefined;
    // Hard isolation: never list suppressions across stores.
    if (!storeId) {
      return [];
    }
    const conditions: DynamicColumn[] = [
      eq(messageSuppressions.storeId, storeId),
    ];

    if (normalized.active !== undefined) {
      const active = normalized.active === true || normalized.active === "true";
      conditions.push(eq(messageSuppressions.active, active));
    }

    if (typeof normalized.email === "string" && normalized.email) {
      conditions.push(
        eq(messageSuppressions.email, normalizeEmail(normalized.email)),
      );
    }

    if (typeof normalized.reason === "string" && normalized.reason) {
      conditions.push(
        eq(
          messageSuppressions.reason,
          normalized.reason as
            "bounce" | "complaint" | "manual" | "unsubscribe",
        ),
      );
    }

    let query = this.db.select().from(messageSuppressions).$dynamic();
    if (conditions.length > 0) {
      query = query.where(and(...conditions));
    }

    return (
      (await query.orderBy(desc(messageSuppressions.createdAt))) as AnyRecord[]
    ).map((row) => toPublicRecord(row));
  }

  async clearSuppressionById(id: string) {
    const [suppression] = await this.db
      .update(messageSuppressions)
      .set({ active: false })
      .where(eq(messageSuppressions.id, id))
      .returning();

    return suppression ? toPublicRecord(suppression as AnyRecord) : null;
  }

  async getSuppressionState(
    email: string,
    messageKind: MessageKind,
    storeId?: string,
  ) {
    const scopedStoreId = requireMessagingStoreId(
      { storeId },
      "suppression state",
    );
    const normalizedEmail = normalizeEmail(email);
    const activeSuppressions = await this.db
      .select()
      .from(messageSuppressions)
      .where(
        and(
          eq(messageSuppressions.storeId, scopedStoreId),
          eq(messageSuppressions.email, normalizedEmail),
          eq(messageSuppressions.active, true),
        ),
      );
    const subscriber = (
      await this.listEmailSubscribers({
        email: normalizedEmail,
        store_id: scopedStoreId,
      })
    )[0];
    const properties =
      (subscriber?.properties as SubscriberProperties | null) ?? {};

    return getSuppressionDecision({
      activeReasons: activeSuppressions.map((item) => item.reason),
      messageKind,
      subscriberEmailStatus: properties.email_status,
      subscriberSubscribed:
        typeof subscriber?.subscribed === "boolean"
          ? subscriber.subscribed
          : undefined,
    });
  }

  async markDiscountRedeemed(code: string, orderId: string) {
    const discount = (await this.listEmailDiscountCodes({ code }))[0];
    if (!discount || discount.redeemed_at) {
      return null;
    }

    return this.updateEmailDiscountCodes({
      id: discount.id,
      order_id: orderId,
      redeemed_at: new Date(),
    });
  }

  async insertCommerceEvent(data: {
    eventId: string;
    eventType: string;
    payload: AnyRecord;
    source?: string;
    storeId: string;
  }) {
    const storeId = requireMessagingStoreId(
      { storeId: data.storeId },
      "commerce event",
    );
    const inserted = await this.db
      .insert(commerceEvents)
      .values({
        eventId: data.eventId,
        eventType: data.eventType,
        payload: data.payload,
        source: data.source ?? "commerce",
        storeId,
      })
      .onConflictDoNothing({ target: commerceEvents.eventId })
      .returning();

    return inserted[0] ? toPublicRecord(inserted[0] as AnyRecord) : null;
  }

  async retrieveCommerceEvent(id: string) {
    const rows = await this.db
      .select()
      .from(commerceEvents)
      .where(eq(commerceEvents.id, id));
    return rows[0] ? toPublicRecord(rows[0] as AnyRecord) : null;
  }

  async markCommerceEventProcessed(id: string) {
    await this.db
      .update(commerceEvents)
      .set({ processedAt: new Date() })
      .where(eq(commerceEvents.id, id));
  }

  async logIntegrationDelivery(data: {
    provider: "resend" | "medusa";
    eventId: string;
    status: string;
    request?: AnyRecord;
    response?: AnyRecord | null;
    error?: string | null;
    deliveredAt?: Date | null;
  }) {
    const [delivery] = await this.db
      .insert(integrationDeliveries)
      .values({
        deliveredAt: data.deliveredAt ?? null,
        error: data.error ?? null,
        eventId: data.eventId,
        provider: data.provider,
        request: data.request ?? {},
        response: data.response ?? null,
        status: data.status,
      })
      .onConflictDoUpdate({
        set: {
          deliveredAt: data.deliveredAt ?? null,
          error: data.error ?? null,
          lastAttemptAt: new Date(),
          request: data.request ?? {},
          response: data.response ?? null,
          status: data.status,
          attemptCount: sql`${integrationDeliveries.attemptCount} + 1`,
        },
        target: [integrationDeliveries.provider, integrationDeliveries.eventId],
      })
      .returning();

    return toPublicRecord(delivery as AnyRecord);
  }

  async claimDelivery(
    input: {
      campaignId?: string;
      campaignRecipientId?: string;
      campaignRevisionId?: string;
      flowId?: string;
      flowRunId?: string;
      flowVersionId?: string;
      idempotencyKey: string;
      messageKind: MessageKind;
      recipientEmail: string;
      templateId: string;
      templateVersionId?: string;
    },
    claimSeconds = 10 * 60,
  ) {
    const now = new Date();
    const claimExpiresAt = new Date(now.getTime() + claimSeconds * 1000);
    await this.db
      .insert(emailDeliveryLedger)
      .values({
        campaignId: input.campaignId ?? null,
        campaignRecipientId: input.campaignRecipientId ?? null,
        campaignRevisionId: input.campaignRevisionId ?? null,
        flowId: input.flowId ?? null,
        flowRunId: input.flowRunId ?? null,
        flowVersionId: input.flowVersionId ?? null,
        idempotencyKey: input.idempotencyKey,
        messageKind: input.messageKind,
        recipientEmail: normalizeEmail(input.recipientEmail),
        templateId: input.templateId,
        templateVersionId: input.templateVersionId ?? null,
      })
      .onConflictDoNothing({ target: emailDeliveryLedger.idempotencyKey });

    const [existing] = await this.db
      .select()
      .from(emailDeliveryLedger)
      .where(eq(emailDeliveryLedger.idempotencyKey, input.idempotencyKey))
      .limit(1);

    if (!existing) {
      throw new Error("Delivery ledger row was not created");
    }
    if (
      existing.state === "sent" ||
      existing.state === "dry_run" ||
      existing.state === "skipped"
    ) {
      return {
        claim: "complete" as const,
        delivery: toPublicRecord(existing as AnyRecord),
      };
    }
    if (
      existing.state === "sending" &&
      existing.claimExpiresAt &&
      existing.claimExpiresAt.getTime() > now.getTime()
    ) {
      return {
        claim: "busy" as const,
        delivery: toPublicRecord(existing as AnyRecord),
      };
    }

    const [claimed] = await this.db
      .update(emailDeliveryLedger)
      .set({
        attemptCount: sql`${emailDeliveryLedger.attemptCount} + 1`,
        claimedAt: now,
        claimExpiresAt,
        lastError: null,
        state: "sending",
        updatedAt: now,
      })
      .where(
        and(
          eq(emailDeliveryLedger.id, existing.id),
          or(
            inArray(emailDeliveryLedger.state, ["pending", "failed"]),
            and(
              eq(emailDeliveryLedger.state, "sending"),
              or(
                isNull(emailDeliveryLedger.claimExpiresAt),
                lte(emailDeliveryLedger.claimExpiresAt, now),
              ),
            ),
          ),
        ),
      )
      .returning();

    return claimed
      ? {
          claim: "acquired" as const,
          delivery: toPublicRecord(claimed as AnyRecord),
        }
      : {
          claim: "busy" as const,
          delivery: toPublicRecord(existing as AnyRecord),
        };
  }

  async completeDelivery(
    idempotencyKey: string,
    input: {
      providerId?: string | null;
      state?: "sent" | "dry_run" | "skipped";
    },
  ) {
    const [delivery] = await this.db
      .update(emailDeliveryLedger)
      .set({
        claimExpiresAt: null,
        lastError: null,
        providerId: input.providerId ?? null,
        state: input.state ?? "sent",
        updatedAt: new Date(),
      })
      .where(eq(emailDeliveryLedger.idempotencyKey, idempotencyKey))
      .returning();
    return delivery ? toPublicRecord(delivery as AnyRecord) : null;
  }

  async failDelivery(idempotencyKey: string, error: string) {
    const [delivery] = await this.db
      .update(emailDeliveryLedger)
      .set({
        claimExpiresAt: null,
        lastError: error.slice(0, 2000),
        state: "failed",
        updatedAt: new Date(),
      })
      .where(eq(emailDeliveryLedger.idempotencyKey, idempotencyKey))
      .returning();
    return delivery ? toPublicRecord(delivery as AnyRecord) : null;
  }

  async snapshotCampaignRecipients(
    campaignId: string,
    campaignRevisionId: string,
    subscribers: AnyRecord[],
  ) {
    return this.db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({
          audienceSnapshottedAt: emailCampaigns.audienceSnapshottedAt,
        })
        .from(emailCampaigns)
        .where(eq(emailCampaigns.id, campaignId))
        .for("update")
        .limit(1);
      if (!campaign) {
        throw new Error(`Campaign not found: ${campaignId}`);
      }

      if (!campaign.audienceSnapshottedAt) {
        if (subscribers.length > 0) {
          await tx
            .insert(emailCampaignRecipients)
            .values(
              subscribers.map((subscriber) => {
                const subscriberId = String(subscriber.id);
                return {
                  campaignId,
                  campaignRevisionId,
                  deliveryKey: `campaign/${campaignId}/${subscriberId}`,
                  email: normalizeEmail(String(subscriber.email)),
                  subscriberId,
                };
              }),
            )
            .onConflictDoNothing({
              target: [
                emailCampaignRecipients.campaignId,
                emailCampaignRecipients.email,
              ],
            });
        }
        await tx
          .update(emailCampaigns)
          .set({
            audienceSnapshottedAt: new Date(),
            recipientCount: subscribers.length,
            updatedAt: new Date(),
          })
          .where(eq(emailCampaigns.id, campaignId));
      }

      const rows = await tx
        .select()
        .from(emailCampaignRecipients)
        .where(eq(emailCampaignRecipients.campaignId, campaignId));
      return rows.map((row) => toPublicRecord(row as AnyRecord));
    });
  }

  async listCampaignRecipients(campaignId: string) {
    const rows = await this.db
      .select()
      .from(emailCampaignRecipients)
      .where(eq(emailCampaignRecipients.campaignId, campaignId));
    return rows.map((row) => toPublicRecord(row as AnyRecord));
  }

  async retrieveCampaignRecipient(id: string) {
    const [row] = await this.db
      .select()
      .from(emailCampaignRecipients)
      .where(eq(emailCampaignRecipients.id, id))
      .limit(1);
    return row ? toPublicRecord(row as AnyRecord) : null;
  }

  async claimCampaignRecipient(id: string, claimSeconds = 10 * 60) {
    const now = new Date();
    const [claimed] = await this.db
      .update(emailCampaignRecipients)
      .set({
        attemptCount: sql`${emailCampaignRecipients.attemptCount} + 1`,
        claimedAt: now,
        claimExpiresAt: new Date(now.getTime() + claimSeconds * 1000),
        lastError: null,
        state: "sending",
        updatedAt: now,
      })
      .where(
        and(
          eq(emailCampaignRecipients.id, id),
          or(
            inArray(emailCampaignRecipients.state, ["pending", "failed"]),
            and(
              eq(emailCampaignRecipients.state, "sending"),
              or(
                isNull(emailCampaignRecipients.claimExpiresAt),
                lte(emailCampaignRecipients.claimExpiresAt, now),
              ),
            ),
          ),
        ),
      )
      .returning();
    return claimed ? toPublicRecord(claimed as AnyRecord) : null;
  }

  async releaseCampaignRecipient(id: string) {
    await this.db
      .update(emailCampaignRecipients)
      .set({
        state: "pending",
        claimedAt: null,
        claimExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(emailCampaignRecipients.id, id),
          eq(emailCampaignRecipients.state, "sending"),
        ),
      );
  }

  async completeCampaignRecipient(
    id: string,
    state: "sent" | "failed" | "skipped",
    input: { error?: string; providerId?: string | null } = {},
  ) {
    const [row] = await this.db
      .update(emailCampaignRecipients)
      .set({
        claimExpiresAt: null,
        lastError: input.error?.slice(0, 2000) ?? null,
        providerId: input.providerId ?? null,
        state,
        updatedAt: new Date(),
      })
      .where(eq(emailCampaignRecipients.id, id))
      .returning();
    return row ? toPublicRecord(row as AnyRecord) : null;
  }

  async refreshCampaignCounts(campaignId: string) {
    const counts = await this.db
      .select({
        count: sql<number>`count(*)::int`,
        state: emailCampaignRecipients.state,
      })
      .from(emailCampaignRecipients)
      .where(eq(emailCampaignRecipients.campaignId, campaignId))
      .groupBy(emailCampaignRecipients.state);
    const byState = Object.fromEntries(
      counts.map((row) => [row.state, Number(row.count)]),
    );
    const recipientCount = Object.values(byState).reduce(
      (sum, count) => sum + count,
      0,
    );
    const sentCount = byState.sent ?? 0;
    const failedCount = byState.failed ?? 0;
    const pendingCount = (byState.pending ?? 0) + (byState.sending ?? 0);
    const [campaign] = await this.db
      .update(emailCampaigns)
      .set({
        failedCount,
        recipientCount,
        sentCount,
        updatedAt: new Date(),
      })
      .where(eq(emailCampaigns.id, campaignId))
      .returning();
    return {
      campaign: campaign ? toPublicRecord(campaign as AnyRecord) : null,
      failedCount,
      pendingCount,
      recipientCount,
      sentCount,
      skippedCount: byState.skipped ?? 0,
    };
  }

  async reserveDiscountForStep(input: {
    code: string;
    currencyCode?: string | null;
    discountType: "percentage" | "fixed";
    discountValue: number;
    expiresAt?: Date | null;
    flowId: string;
    flowRunId: string;
    stepKey: string;
    subscriberEmail: string;
    usageLimit: number;
  }) {
    const [inserted] = await this.db
      .insert(emailDiscountCodes)
      .values({
        code: input.code,
        currencyCode: input.currencyCode ?? null,
        discountType: input.discountType,
        discountValue: input.discountValue,
        expiresAt: input.expiresAt ?? null,
        flowId: input.flowId,
        flowRunId: input.flowRunId,
        id: createId("emdisc"),
        promotionId: null,
        stepKey: input.stepKey,
        subscriberEmail: normalizeEmail(input.subscriberEmail),
        usageLimit: input.usageLimit,
      })
      .onConflictDoNothing()
      .returning();

    if (inserted) {
      return { created: true, discount: toPublicRecord(inserted as AnyRecord) };
    }
    const [existing] = await this.db
      .select()
      .from(emailDiscountCodes)
      .where(
        and(
          eq(emailDiscountCodes.flowRunId, input.flowRunId),
          eq(emailDiscountCodes.stepKey, input.stepKey),
        ),
      )
      .limit(1);
    if (!existing) {
      throw new Error("Could not reserve discount code");
    }
    return { created: false, discount: toPublicRecord(existing as AnyRecord) };
  }

  async completeDiscountPromotion(id: string, promotionId: string) {
    const [row] = await this.db
      .update(emailDiscountCodes)
      .set({ promotionId, updatedAt: new Date() })
      .where(eq(emailDiscountCodes.id, id))
      .returning();
    return row ? toPublicRecord(row as AnyRecord) : null;
  }

  async recordAdminAudit(input: {
    action: string;
    actorEmail: string;
    outcome: string;
    requestId: string;
    resourceId?: string;
    resourceType: string;
  }) {
    await this.db.insert(adminAuditLogs).values({
      action: input.action,
      actorEmail: normalizeEmail(input.actorEmail),
      outcome: input.outcome,
      requestId: input.requestId,
      resourceId: input.resourceId ?? null,
      resourceType: input.resourceType,
    });
  }

  async consumePublicRateLimit(input: {
    action: string;
    keyHash: string;
    limit: number;
    now?: Date;
    windowSeconds: number;
  }) {
    const now = input.now ?? new Date();
    const windowMs = input.windowSeconds * 1000;
    const windowStart = new Date(
      Math.floor(now.getTime() / windowMs) * windowMs,
    );
    const expiresAt = new Date(windowStart.getTime() + windowMs * 2);

    if (Math.random() < 0.02) {
      await this.db
        .delete(publicRateLimits)
        .where(lt(publicRateLimits.expiresAt, now));
    }

    const [bucket] = await this.db
      .insert(publicRateLimits)
      .values({
        action: input.action,
        count: 1,
        expiresAt,
        keyHash: input.keyHash,
        windowStart,
      })
      .onConflictDoUpdate({
        set: {
          count: sql`${publicRateLimits.count} + 1`,
          expiresAt,
          updatedAt: now,
        },
        target: [
          publicRateLimits.action,
          publicRateLimits.keyHash,
          publicRateLimits.windowStart,
        ],
      })
      .returning({ count: publicRateLimits.count });

    const count = bucket?.count ?? input.limit + 1;
    return {
      allowed: count <= input.limit,
      count,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000),
      ),
    };
  }

  async getDashboardStats(storeId?: string) {
    if (!storeId) {
      return {
        active_subscribers: 0,
        active_suppressions: 0,
        campaigns: 0,
        email_events: 0,
        flows: 0,
        subscribers: 0,
      };
    }
    const [
      events,
      subscribers,
      activeSubscribers,
      campaigns,
      flows,
      suppressions,
    ] = await Promise.all([
      this.db.execute<{ count: number }>(sql`
          select count(*)::int as count
          from email_event e
          where e.deleted_at is null
            and (
              exists (
                select 1 from email_campaign c
                where c.deleted_at is null
                  and c.store_id = ${storeId}
                  and (
                    c.id = e.campaign_id
                    or c.id = e.metadata->>'campaign_id'
                  )
              )
              or exists (
                select 1
                from email_flow_run r
                inner join email_flow f on f.id = r.flow_id
                where r.id = e.flow_run_id
                  and f.store_id = ${storeId}
                  and r.deleted_at is null
                  and f.deleted_at is null
              )
              or exists (
                select 1 from email_subscriber s
                where s.store_id = ${storeId}
                  and s.deleted_at is null
                  and lower(s.email) = lower(e.subscriber_email)
              )
            )
        `),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailSubscribers)
        .where(
          and(
            isNull(emailSubscribers.deletedAt),
            eq(emailSubscribers.storeId, storeId),
          ),
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailSubscribers)
        .where(
          and(
            isNull(emailSubscribers.deletedAt),
            eq(emailSubscribers.subscribed, true),
            eq(emailSubscribers.storeId, storeId),
          ),
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailCampaigns)
        .where(
          and(
            isNull(emailCampaigns.deletedAt),
            eq(emailCampaigns.storeId, storeId),
          ),
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailFlows)
        .where(
          and(isNull(emailFlows.deletedAt), eq(emailFlows.storeId, storeId)),
        ),
      this.db.execute<{ count: number }>(sql`
          select count(*)::int as count
          from message_suppression m
          where m.active = true
            and exists (
              select 1 from email_subscriber s
              where s.store_id = ${storeId}
                and s.deleted_at is null
                and lower(s.email) = lower(m.email)
            )
        `),
    ]);

    const eventCount =
      rowsFromExecute<{ count: number }>(events)[0]?.count ?? 0;
    const suppressionCount =
      rowsFromExecute<{ count: number }>(suppressions)[0]?.count ?? 0;

    return {
      active_subscribers: activeSubscribers[0]?.count ?? 0,
      active_suppressions: suppressionCount,
      campaigns: campaigns[0]?.count ?? 0,
      email_events: eventCount,
      flows: flows[0]?.count ?? 0,
      subscribers: subscribers[0]?.count ?? 0,
    };
  }

  async getAdminSettings() {
    const installation = await installationRow();
    const [[lastCommerceEvent], runtime] = await Promise.all([
      this.db
        .select()
        .from(commerceEvents)
        .orderBy(desc(commerceEvents.receivedAt))
        .limit(1),
      this.getRuntimeSettings(),
    ]);
    return {
      env: {
        app_url: process.env.APP_URL ?? null,
        commerce_command_configured: Boolean(
          process.env.COMMERCE_COMMAND_URL &&
          process.env.COMMERCE_COMMAND_SHARED_SECRET,
        ),
        commerce_event_secret_configured: Boolean(
          process.env.COMMERCE_EVENT_WEBHOOK_SECRET ??
          process.env.MEDUSA_EVENT_WEBHOOK_SECRET,
        ),
        commerce_mode: process.env.MESSAGING_MODE ?? null,
        resend_api_key_configured: Boolean(
          installation.credentials.resendApiKey || process.env.RESEND_API_KEY,
        ),
        resend_webhook_secret_configured: Boolean(
          installation.credentials.resendWebhookSecret ||
          process.env.RESEND_WEBHOOK_SECRET,
        ),
      },
      runtime: {
        email_from: runtime.emailFrom,
        email_logo_url: runtime.emailLogoUrl,
        email_sender_name: runtime.emailSenderName,
        source: runtime.source,
      },
      commerce_handshake: {
        last_event: lastCommerceEvent
          ? toPublicRecord(lastCommerceEvent as AnyRecord)
          : null,
      },
    };
  }

  async getRuntimeSettings(): Promise<MessagingRuntimeSettings> {
    const rows = await this.db
      .select({ key: runtimeSettings.key, value: runtimeSettings.value })
      .from(runtimeSettings)
      .where(inArray(runtimeSettings.key, Object.values(RUNTIME_SETTING_KEYS)));
    const values = new Map(rows.map((row) => [row.key, row.value]));
    const environmentValues = {
      emailFrom: process.env.EMAIL_FROM?.trim(),
      emailLogoUrl: process.env.EMAIL_LOGO_URL?.trim() || undefined,
      emailSenderName: process.env.EMAIL_SENDER_NAME?.trim(),
    };
    if (
      environmentValues.emailLogoUrl &&
      !isValidEmailLogoUrl(environmentValues.emailLogoUrl)
    ) {
      throw new Error("EMAIL_LOGO_URL must be an absolute HTTPS URL");
    }
    const hasEnvironmentFallback = Object.values(environmentValues).some(
      (value) => value !== undefined,
    );
    return {
      emailFrom:
        runtimeString(values.get(RUNTIME_SETTING_KEYS.emailFrom)) ??
        environmentValues.emailFrom ??
        runtimeDefaults.emailFrom,
      emailLogoUrl:
        runtimeString(values.get(RUNTIME_SETTING_KEYS.emailLogoUrl), true) ??
        environmentValues.emailLogoUrl ??
        runtimeDefaults.emailLogoUrl,
      emailSenderName:
        runtimeString(values.get(RUNTIME_SETTING_KEYS.emailSenderName)) ??
        environmentValues.emailSenderName ??
        runtimeDefaults.emailSenderName,
      source:
        values.size === Object.keys(RUNTIME_SETTING_KEYS).length
          ? "database"
          : hasEnvironmentFallback
            ? "environment"
            : "defaults",
    };
  }

  async updateRuntimeSettings(input: MessagingRuntimeSettingsUpdate) {
    const current = await this.getRuntimeSettings();
    const next = {
      emailFrom: input.emailFrom?.trim() ?? current.emailFrom,
      emailLogoUrl: input.emailLogoUrl?.trim() ?? current.emailLogoUrl,
      emailSenderName: input.emailSenderName?.trim() ?? current.emailSenderName,
    };
    if (!/^\S+@\S+\.\S+$/.test(next.emailFrom)) {
      throw new Error("A valid sender email is required");
    }
    if (!next.emailSenderName) {
      throw new Error("A sender name is required");
    }
    if (!isValidEmailLogoUrl(next.emailLogoUrl)) {
      throw new Error("Email logo must be an absolute HTTPS URL");
    }
    for (const [field, key] of Object.entries(RUNTIME_SETTING_KEYS)) {
      await this.db
        .insert(runtimeSettings)
        .values({ key, value: next[field as keyof typeof next] })
        .onConflictDoUpdate({
          set: {
            updatedAt: new Date(),
            value: next[field as keyof typeof next],
          },
          target: runtimeSettings.key,
        });
    }
    return this.getRuntimeSettings();
  }

  async getEmailTemplateBrandContext(
    runtimeOrStoreId?: MessagingRuntimeSettings | string,
    maybeStoreId?: string,
  ): Promise<Record<string, string>> {
    const runtime =
      runtimeOrStoreId && typeof runtimeOrStoreId === "object"
        ? runtimeOrStoreId
        : undefined;
    const storeId =
      typeof runtimeOrStoreId === "string"
        ? runtimeOrStoreId
        : typeof maybeStoreId === "string"
          ? maybeStoreId
          : undefined;
    const settings = runtime ?? (await this.getRuntimeSettings());
    if (storeId) {
      const store = await storeRow(storeId);
      const merchant = store.merchant as
        | {
            logoUrl?: string;
            storeName?: string;
            storefrontUrl?: string;
            senderName?: string;
          }
        | null
        | undefined;
      // The global logo (settings / EMAIL_LOGO_URL) belongs to the primary
      // store. Other stores use only their own logo so one brand's logo never
      // appears in another brand's email.
      const ownLogo = merchant?.logoUrl?.trim() ?? "";
      const emailLogoUrl =
        ownLogo ||
        (storeId === (await primaryStoreId()) ? settings.emailLogoUrl : "");
      return {
        ...brandKitTemplateContext(normalizeBrandKit(store.brand_kit)),
        email_logo_url: emailLogoUrl,
        store_name:
          merchant?.storeName ??
          merchant?.senderName ??
          store.name ??
          settings.emailSenderName,
        store_url:
          merchant?.storefrontUrl ??
          (store.shop_domain ? `https://${store.shop_domain}` : null) ??
          process.env.STOREFRONT_URL?.replace(/\/$/, "") ??
          "https://example.com",
      };
    }
    // Fail closed for multi-store: callers must pass storeId for branded sends.
    return {
      ...brandKitTemplateContext(DEFAULT_BRAND_KIT),
      email_logo_url: settings.emailLogoUrl,
      store_name: settings.emailSenderName,
      store_url:
        process.env.STOREFRONT_URL?.replace(/\/$/, "") ?? "https://example.com",
    };
  }

  private async checkFlowReentry(flow: AnyRecord, email: string) {
    const normalizedEmail = normalizeEmail(email);

    const previousRuns = await this.listEmailFlowRuns({
      flow_id: flow.id,
      subscriber_email: normalizedEmail,
    });
    return getFlowReentryDecision({
      duration: Number(flow.reentry_duration ?? 0),
      mode:
        typeof flow.reentry_mode === "string" ? flow.reentry_mode : undefined,
      previousRuns,
      unit:
        typeof flow.reentry_unit === "string" ? flow.reentry_unit : undefined,
    });
  }
}

let service: MessagingService | undefined;

export function getMessagingService(db: EilishMessagingDb = getDb()) {
  if (!service) {
    service = new MessagingService(db);
  }

  return service;
}

/**
 * Profile numbers copied onto a flow run when it starts, so condition steps
 * can branch on them (e.g. VIP thank-you on the 3rd / 5th / 10th order).
 * Event context wins when it sets the same key.
 */
export function subscriberSnapshot(
  subscriber: Record<string, unknown> | null,
): Record<string, number> {
  const properties = (subscriber?.properties ?? {}) as Record<string, unknown>;
  const snapshot: Record<string, number> = {};
  const orderCount = Number(properties.order_count);
  if (properties.order_count != null && Number.isFinite(orderCount))
    snapshot.subscriber_order_count = orderCount;
  const totalSpent = Number(properties.total_spent);
  if (properties.total_spent != null && Number.isFinite(totalSpent))
    snapshot.subscriber_total_spent = totalSpent;
  return snapshot;
}
