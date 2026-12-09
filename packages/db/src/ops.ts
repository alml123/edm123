/**
 * Observability + send safety net.
 *
 * - Emergency pause (global or per store): every send is deferred, never
 *   dropped, until the pause is lifted.
 * - Per-store rolling 24h marketing send cap: sends over the cap are deferred.
 * - Worker heartbeat, queue backlog, delivery failures and alerts for the
 *   admin health page and proactive alert emails.
 *
 * Store isolation: every per-store figure is keyed by the store that sent it;
 * nothing here ever moves work between stores.
 */
import { EmailDeliveryDisabledError } from "@ermes/core/installation";

import { getPool } from "./client.js";

const SAFETY_KEY = "send_safety";

export interface StoreSendSafety {
  paused?: boolean;
  paused_at?: string | null;
  paused_by?: string | null;
  reason?: string | null;
  /** Explicit rolling-24h marketing cap. null/absent = automatic default. */
  daily_cap?: number | null;
}

export interface SendSafety {
  global_paused: boolean;
  global_paused_at?: string | null;
  global_paused_by?: string | null;
  global_reason?: string | null;
  stores: Record<string, StoreSendSafety>;
}

/** Thrown when sending is paused; the worker defers the job (no retry used). */
export class SendPausedError extends EmailDeliveryDisabledError {
  readonly retryAfterMs = 2 * 60_000;
  constructor(scope: "global" | "store", storeId?: string) {
    super();
    this.name = "SendPausedError";
    this.message =
      scope === "global"
        ? "All sending is paused (emergency pause)"
        : `Sending is paused for store ${storeId}`;
  }
}

/** Thrown when a store reached its rolling 24h marketing cap; job is deferred. */
export class SendCapReachedError extends EmailDeliveryDisabledError {
  readonly retryAfterMs = 15 * 60_000;
  constructor(storeId: string, sent: number, cap: number) {
    super();
    this.name = "SendCapReachedError";
    this.message = `Store ${storeId} reached its 24h send cap (${sent}/${cap})`;
  }
}

export function deferDelayMs(error: unknown, fallback = 60_000): number {
  const value = (error as { retryAfterMs?: unknown } | null)?.retryAfterMs;
  return typeof value === "number" && value > 0 ? value : fallback;
}

function normalizeSafety(value: unknown): SendSafety {
  const raw = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const stores =
    raw.stores && typeof raw.stores === "object"
      ? (raw.stores as Record<string, StoreSendSafety>)
      : {};
  return {
    global_paused: raw.global_paused === true,
    global_paused_at: (raw.global_paused_at as string | null) ?? null,
    global_paused_by: (raw.global_paused_by as string | null) ?? null,
    global_reason: (raw.global_reason as string | null) ?? null,
    stores,
  };
}

export async function getSendSafety(): Promise<SendSafety> {
  const { rows } = await getPool().query(
    "SELECT value FROM runtime_setting WHERE key=$1",
    [SAFETY_KEY],
  );
  return normalizeSafety(rows[0]?.value);
}

async function updateSendSafety(
  mutate: (current: SendSafety) => SendSafety,
): Promise<SendSafety> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO runtime_setting(key, value) VALUES ($1, '{}'::jsonb)
       ON CONFLICT (key) DO NOTHING`,
      [SAFETY_KEY],
    );
    const { rows } = await client.query(
      "SELECT value FROM runtime_setting WHERE key=$1 FOR UPDATE",
      [SAFETY_KEY],
    );
    const next = mutate(normalizeSafety(rows[0]?.value));
    await client.query(
      "UPDATE runtime_setting SET value=$2::jsonb, updated_at=now() WHERE key=$1",
      [SAFETY_KEY, JSON.stringify(next)],
    );
    await client.query("COMMIT");
    safetyCache = undefined;
    return next;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function setSendPause(input: {
  storeId: string | null;
  paused: boolean;
  actor: string;
  reason?: string | null;
}): Promise<SendSafety> {
  const now = new Date().toISOString();
  if (input.storeId) {
    const { rowCount } = await getPool().query(
      "SELECT 1 FROM ermes_store WHERE id=$1",
      [input.storeId],
    );
    if (!rowCount) throw new Error("Store not found");
  }
  return updateSendSafety((current) => {
    if (!input.storeId) {
      return {
        ...current,
        global_paused: input.paused,
        global_paused_at: input.paused ? now : null,
        global_paused_by: input.paused ? input.actor : null,
        global_reason: input.paused ? (input.reason ?? null) : null,
      };
    }
    const store = current.stores[input.storeId] ?? {};
    return {
      ...current,
      stores: {
        ...current.stores,
        [input.storeId]: {
          ...store,
          paused: input.paused,
          paused_at: input.paused ? now : null,
          paused_by: input.paused ? input.actor : null,
          reason: input.paused ? (input.reason ?? null) : null,
        },
      },
    };
  });
}

export async function setStoreDailyCap(
  storeId: string,
  cap: number | null,
): Promise<SendSafety> {
  if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 10_000_000))
    throw new Error("Daily cap must be a whole number between 1 and 10000000");
  const { rowCount } = await getPool().query(
    "SELECT 1 FROM ermes_store WHERE id=$1",
    [storeId],
  );
  if (!rowCount) throw new Error("Store not found");
  return updateSendSafety((current) => ({
    ...current,
    stores: {
      ...current.stores,
      [storeId]: { ...(current.stores[storeId] ?? {}), daily_cap: cap },
    },
  }));
}

let safetyCache: { at: number; value: SendSafety } | undefined;
const SAFETY_TTL_MS = 5_000;

async function cachedSendSafety(): Promise<SendSafety> {
  if (safetyCache && Date.now() - safetyCache.at < SAFETY_TTL_MS)
    return safetyCache.value;
  const value = await getSendSafety();
  safetyCache = { at: Date.now(), value };
  return value;
}

/** Test hook. */
export function resetSendSafetyCache() {
  safetyCache = undefined;
  defaultCapCache.clear();
}

/** Default cap: 1.5x the store's subscribed list, at least 1000 per 24h. */
export const DEFAULT_CAP_MULTIPLIER = 1.5;
export const DEFAULT_CAP_FLOOR = 1000;
const defaultCapCache = new Map<string, { at: number; cap: number }>();

async function defaultDailyCap(storeId: string): Promise<number> {
  const hit = defaultCapCache.get(storeId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.cap;
  const { rows } = await getPool().query(
    `SELECT count(*)::int AS n FROM email_subscriber
     WHERE store_id=$1 AND subscribed=true AND deleted_at IS NULL`,
    [storeId],
  );
  const cap = Math.max(
    DEFAULT_CAP_FLOOR,
    Math.ceil(Number(rows[0]?.n ?? 0) * DEFAULT_CAP_MULTIPLIER),
  );
  defaultCapCache.set(storeId, { at: Date.now(), cap });
  return cap;
}

export async function effectiveDailyCap(
  storeId: string,
  safety?: SendSafety,
): Promise<{ cap: number; explicit: boolean }> {
  const explicit = (safety ?? (await cachedSendSafety())).stores[storeId]
    ?.daily_cap;
  if (typeof explicit === "number" && explicit > 0)
    return { cap: explicit, explicit: true };
  return { cap: await defaultDailyCap(storeId), explicit: false };
}

export async function storeSentLast24h(storeId: string): Promise<number> {
  try {
    const { rows } = await getPool().query(
      `SELECT coalesce(sum(sent), 0)::int AS n FROM store_send_counter
       WHERE store_id=$1 AND bucket > now() - interval '24 hours'`,
      [storeId],
    );
    return Number(rows[0]?.n ?? 0);
  } catch (error) {
    // Deploy window: the worker can boot before web applies migration 0026.
    if ((error as { code?: string }).code === "42P01") return 0;
    throw error;
  }
}

/**
 * Gate checked right before a provider send. Paused => SendPausedError;
 * marketing over cap => SendCapReachedError. Both extend
 * EmailDeliveryDisabledError so the worker defers the job instead of failing.
 */
export async function assertSendAllowed(
  storeId: string,
  messageKind: "marketing" | "transactional" | string,
): Promise<void> {
  const safety = await cachedSendSafety();
  if (safety.global_paused) throw new SendPausedError("global");
  if (safety.stores[storeId]?.paused)
    throw new SendPausedError("store", storeId);
  if (messageKind !== "marketing") return;
  const { cap } = await effectiveDailyCap(storeId, safety);
  const sent = await storeSentLast24h(storeId);
  if (sent >= cap) throw new SendCapReachedError(storeId, sent, cap);
}

/** Pause-only gate (used before a campaign fans out). */
export async function assertNotPaused(storeId: string): Promise<void> {
  const safety = await cachedSendSafety();
  if (safety.global_paused) throw new SendPausedError("global");
  if (safety.stores[storeId]?.paused)
    throw new SendPausedError("store", storeId);
}

export async function recordStoreSend(
  storeId: string,
  messageKind: string,
): Promise<void> {
  if (messageKind !== "marketing") return;
  await getPool().query(
    `INSERT INTO store_send_counter(store_id, bucket, sent)
     VALUES ($1, date_trunc('hour', now()), 1)
     ON CONFLICT (store_id, bucket) DO UPDATE SET sent = store_send_counter.sent + 1`,
    [storeId],
  );
}

// ---------------------------------------------------------------------------
// Heartbeats

export async function recordHeartbeat(input: {
  service: string;
  version: string | null;
  startedAt: Date;
  info?: Record<string, unknown>;
}) {
  await getPool().query(
    `INSERT INTO ops_heartbeat(service, version, started_at, last_seen_at, info)
     VALUES ($1, $2, $3, now(), $4::jsonb)
     ON CONFLICT (service) DO UPDATE SET version=EXCLUDED.version,
       started_at=EXCLUDED.started_at, last_seen_at=now(), info=EXCLUDED.info`,
    [
      input.service,
      input.version,
      input.startedAt,
      JSON.stringify(input.info ?? {}),
    ],
  );
}

export function runtimeVersion(): string | null {
  const sha =
    process.env.RAILWAY_GIT_COMMIT_SHA ??
    process.env.GIT_COMMIT_SHA ??
    process.env.SOURCE_COMMIT ??
    null;
  return sha ? sha.slice(0, 12) : null;
}

// ---------------------------------------------------------------------------
// Health snapshot

export interface QueueStat {
  name: string;
  ready: number;
  delayed: number;
  active: number;
  failed_24h: number;
  oldest_ready_at: string | null;
}

export async function getQueueStats(): Promise<QueueStat[] | null> {
  try {
    const { rows } = await getPool().query(
      `SELECT name,
        count(*) FILTER (WHERE state IN ('created','retry') AND start_after <= now())::int AS ready,
        count(*) FILTER (WHERE state IN ('created','retry') AND start_after > now())::int AS delayed,
        count(*) FILTER (WHERE state = 'active')::int AS active,
        count(*) FILTER (WHERE state = 'failed' AND completed_on > now() - interval '24 hours')::int AS failed_24h,
        min(start_after) FILTER (WHERE state IN ('created','retry') AND start_after <= now()) AS oldest_ready_at
       FROM pgboss.job
       WHERE state IN ('created','retry','active','failed')
       GROUP BY name ORDER BY name`,
    );
    return rows.map((row) => ({
      ...row,
      oldest_ready_at: row.oldest_ready_at
        ? new Date(row.oldest_ready_at).toISOString()
        : null,
    })) as QueueStat[];
  } catch {
    return null;
  }
}

async function recentFailedJobs() {
  try {
    const { rows } = await getPool().query(
      `SELECT name, completed_on, retry_count, left(coalesce(output::text, ''), 400) AS output
       FROM pgboss.job WHERE state='failed' AND completed_on > now() - interval '24 hours'
       ORDER BY completed_on DESC LIMIT 10`,
    );
    return rows;
  } catch {
    return [];
  }
}

export interface StoreHealth {
  store_id: string;
  name: string;
  delivery_enabled: boolean;
  paused: boolean;
  paused_at: string | null;
  paused_by: string | null;
  reason: string | null;
  daily_cap: number;
  daily_cap_explicit: boolean;
  sent_24h_counter: number;
  sent_24h: number;
  bounced_24h: number;
  complained_24h: number;
  failed_deliveries_24h: number;
  failed_flow_runs_24h: number;
  active_campaigns: number;
}

async function storeMetrics(hours: number) {
  const pool = getPool();
  const interval = `${hours} hours`;
  const [events, failed, runs, campaigns] = await Promise.all([
    pool.query(
      `SELECT s.metadata->>'store_id' AS store_id,
         count(*)::int AS sent,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM email_event b
           WHERE b.message_id = s.message_id AND b.event_type='bounced' AND b.deleted_at IS NULL))::int AS bounced,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM email_event c
           WHERE c.message_id = s.message_id AND c.event_type='complained' AND c.deleted_at IS NULL))::int AS complained
       FROM email_event s
       WHERE s.event_type='sent' AND s.deleted_at IS NULL AND s.message_id IS NOT NULL
         AND s.created_at > now() - $1::interval
       GROUP BY 1`,
      [interval],
    ),
    pool.query(
      `SELECT coalesce(f.store_id, c.store_id) AS store_id, count(*)::int AS n
       FROM email_delivery_ledger l
       LEFT JOIN email_flow f ON f.id = l.flow_id
       LEFT JOIN email_campaign c ON c.id = l.campaign_id
       WHERE l.state='failed' AND l.updated_at > now() - $1::interval
       GROUP BY 1`,
      [interval],
    ),
    pool.query(
      `SELECT store_id, count(*)::int AS n FROM email_flow_run
       WHERE status='failed' AND updated_at > now() - $1::interval
       GROUP BY 1`,
      [interval],
    ),
    pool.query(
      `SELECT store_id, count(*)::int AS n FROM email_campaign
       WHERE status IN ('scheduled','sending') AND deleted_at IS NULL
       GROUP BY 1`,
    ),
  ]);
  const byStore = <T>(rows: T[]) =>
    new Map(
      rows.map((row) => [
        String((row as { store_id: unknown }).store_id),
        row as T,
      ]),
    );
  return {
    events: byStore(
      events.rows as {
        store_id: string;
        sent: number;
        bounced: number;
        complained: number;
      }[],
    ),
    failed: byStore(failed.rows as { store_id: string; n: number }[]),
    runs: byStore(runs.rows as { store_id: string; n: number }[]),
    campaigns: byStore(campaigns.rows as { store_id: string; n: number }[]),
  };
}

export async function getStoreHealth(hours = 24): Promise<StoreHealth[]> {
  const [{ rows: stores }, safety, metrics] = await Promise.all([
    getPool().query(
      "SELECT id, name, delivery_enabled FROM ermes_store ORDER BY created_at ASC, id ASC",
    ),
    getSendSafety(),
    storeMetrics(hours),
  ]);
  const result: StoreHealth[] = [];
  for (const store of stores as {
    id: string;
    name: string;
    delivery_enabled: boolean;
  }[]) {
    const s = safety.stores[store.id] ?? {};
    const cap = await effectiveDailyCap(store.id, safety);
    const ev = metrics.events.get(store.id);
    result.push({
      active_campaigns: metrics.campaigns.get(store.id)?.n ?? 0,
      bounced_24h: ev?.bounced ?? 0,
      complained_24h: ev?.complained ?? 0,
      daily_cap: cap.cap,
      daily_cap_explicit: cap.explicit,
      delivery_enabled: store.delivery_enabled,
      failed_deliveries_24h: metrics.failed.get(store.id)?.n ?? 0,
      failed_flow_runs_24h: metrics.runs.get(store.id)?.n ?? 0,
      name: store.name,
      paused: s.paused === true,
      paused_at: s.paused_at ?? null,
      paused_by: s.paused_by ?? null,
      reason: s.reason ?? null,
      sent_24h: ev?.sent ?? 0,
      sent_24h_counter: await storeSentLast24h(store.id),
      store_id: store.id,
    });
  }
  return result;
}

export async function recentDeliveryFailures(limit = 20) {
  const { rows } = await getPool().query(
    `SELECT l.updated_at, l.recipient_email, l.message_kind, l.attempt_count,
       left(coalesce(l.last_error, ''), 300) AS last_error,
       l.flow_id, l.campaign_id,
       coalesce(f.store_id, c.store_id) AS store_id,
       coalesce(f.name, c.name) AS source_name
     FROM email_delivery_ledger l
     LEFT JOIN email_flow f ON f.id = l.flow_id
     LEFT JOIN email_campaign c ON c.id = l.campaign_id
     WHERE l.state='failed' AND l.updated_at > now() - interval '7 days'
     ORDER BY l.updated_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function listHeartbeats() {
  const { rows } = await getPool().query(
    "SELECT service, version, started_at, last_seen_at, info FROM ops_heartbeat ORDER BY service",
  );
  return rows;
}

// ---------------------------------------------------------------------------
// Alerts

export type AlertSeverity = "info" | "warning" | "critical";

export interface OpsAlertCandidate {
  key: string;
  severity: AlertSeverity;
  store_id: string | null;
  title: string;
  detail: string;
}

export interface OpsAlertRow extends OpsAlertCandidate {
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  notified_at: string | null;
}

/** Thresholds are exported so tests and the UI describe the same rules. */
export const ALERT_RULES = {
  queueLagMinutes: 15,
  workerStaleMinutes: 5,
  failedDeliveriesPerHour: 5,
  failedFlowRunsPerHour: 3,
  bounceRateWarn: 0.05,
  bounceRateCritical: 0.1,
  complaintRateCritical: 0.003,
  complaintCountCritical: 3,
  minSentForRates: 100,
  renotifyHours: 12,
} as const;

const DELIVERY_QUEUES = [
  "email-flows.execute-step",
  "email-campaigns.send",
  "email-campaigns.send-recipient",
  "commerce-events.process",
  "email-flows.start",
];

export async function computeAlertCandidates(): Promise<OpsAlertCandidate[]> {
  const out: OpsAlertCandidate[] = [];

  const queues = (await getQueueStats()) ?? [];
  for (const q of queues) {
    if (!DELIVERY_QUEUES.includes(q.name) || !q.oldest_ready_at) continue;
    const lagMin = (Date.now() - new Date(q.oldest_ready_at).getTime()) / 60000;
    if (lagMin >= ALERT_RULES.queueLagMinutes) {
      out.push({
        detail: `${q.ready} jobs waiting; oldest ${Math.round(lagMin)} min. Worker may be down or overloaded.`,
        key: `queue_lag:${q.name}`,
        severity: "critical",
        store_id: null,
        title: `Queue backlog: ${q.name}`,
      });
    }
  }

  const stores = await getStoreHealth(24);
  const hourly = await storeMetrics(1);
  for (const s of stores) {
    const failedHour = hourly.failed.get(s.store_id)?.n ?? 0;
    if (failedHour >= ALERT_RULES.failedDeliveriesPerHour) {
      out.push({
        detail: `${failedHour} deliveries failed in the last hour (Resend errors). Check the health page for messages.`,
        key: `send_failures:${s.store_id}`,
        severity: "critical",
        store_id: s.store_id,
        title: `${s.name}: send failures`,
      });
    }
    const failedRuns = hourly.runs.get(s.store_id)?.n ?? 0;
    if (failedRuns >= ALERT_RULES.failedFlowRunsPerHour) {
      out.push({
        detail: `${failedRuns} flow runs failed in the last hour.`,
        key: `flow_failures:${s.store_id}`,
        severity: "warning",
        store_id: s.store_id,
        title: `${s.name}: flow runs failing`,
      });
    }
    if (s.sent_24h >= ALERT_RULES.minSentForRates) {
      const bounceRate = s.bounced_24h / s.sent_24h;
      if (bounceRate >= ALERT_RULES.bounceRateWarn) {
        out.push({
          detail: `${s.bounced_24h}/${s.sent_24h} sends bounced in 24h (${(bounceRate * 100).toFixed(1)}%). Consider pausing and cleaning the audience.`,
          key: `bounce_rate:${s.store_id}`,
          severity:
            bounceRate >= ALERT_RULES.bounceRateCritical
              ? "critical"
              : "warning",
          store_id: s.store_id,
          title: `${s.name}: high bounce rate`,
        });
      }
    }
    const complaintRate = s.sent_24h ? s.complained_24h / s.sent_24h : 0;
    if (
      s.complained_24h >= ALERT_RULES.complaintCountCritical ||
      (s.sent_24h >= ALERT_RULES.minSentForRates &&
        complaintRate >= ALERT_RULES.complaintRateCritical)
    ) {
      out.push({
        detail: `${s.complained_24h} spam complaints in 24h (${(complaintRate * 100).toFixed(2)}%). Gmail/Yahoo start filtering at 0.3%.`,
        key: `complaints:${s.store_id}`,
        severity: "critical",
        store_id: s.store_id,
        title: `${s.name}: spam complaints`,
      });
    }
    if (s.sent_24h_counter >= s.daily_cap) {
      out.push({
        detail: `${s.sent_24h_counter}/${s.daily_cap} marketing sends in 24h. Further marketing sends are held until the window frees up.`,
        key: `send_cap:${s.store_id}`,
        severity: "warning",
        store_id: s.store_id,
        title: `${s.name}: 24h send cap reached`,
      });
    }
  }

  return out;
}

/**
 * Upsert current candidates, resolve the ones that cleared, and return the
 * open warning/critical alerts that should be (re)notified now.
 */
export async function syncOpsAlerts(
  candidates: OpsAlertCandidate[],
): Promise<OpsAlertRow[]> {
  const pool = getPool();
  for (const c of candidates) {
    await pool.query(
      `INSERT INTO ops_alert(key, severity, store_id, title, detail)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (key) DO UPDATE SET
         severity=EXCLUDED.severity, store_id=EXCLUDED.store_id,
         title=EXCLUDED.title, detail=EXCLUDED.detail, last_seen_at=now(),
         first_seen_at=CASE WHEN ops_alert.resolved_at IS NULL THEN ops_alert.first_seen_at ELSE now() END,
         notified_at=CASE WHEN ops_alert.resolved_at IS NULL THEN ops_alert.notified_at ELSE NULL END,
         resolved_at=NULL`,
      [c.key, c.severity, c.store_id, c.title, c.detail],
    );
  }
  const keys = candidates.map((c) => c.key);
  await pool.query(
    `UPDATE ops_alert SET resolved_at=now()
     WHERE resolved_at IS NULL AND NOT (key = ANY($1::text[]))`,
    [keys],
  );
  const { rows } = await pool.query(
    `SELECT * FROM ops_alert
     WHERE resolved_at IS NULL AND severity IN ('warning','critical')
       AND (notified_at IS NULL OR notified_at < now() - ($1 || ' hours')::interval)
     ORDER BY severity DESC, first_seen_at ASC`,
    [String(ALERT_RULES.renotifyHours)],
  );
  return rows as OpsAlertRow[];
}

export async function markAlertsNotified(keys: string[]) {
  if (!keys.length) return;
  await getPool().query(
    "UPDATE ops_alert SET notified_at=now() WHERE key = ANY($1::text[])",
    [keys],
  );
}

export async function listOpsAlerts(): Promise<OpsAlertRow[]> {
  const { rows } = await getPool().query(
    `SELECT * FROM ops_alert
     WHERE resolved_at IS NULL OR resolved_at > now() - interval '24 hours'
     ORDER BY (resolved_at IS NULL) DESC,
       CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
       last_seen_at DESC
     LIMIT 50`,
  );
  return rows as OpsAlertRow[];
}

export async function listAdminEmails(): Promise<string[]> {
  const { rows } = await getPool().query(
    "SELECT email FROM ermes_admin ORDER BY email",
  );
  return rows.map((row) => String(row.email));
}

export async function getOpsHealth() {
  const [heartbeats, queues, failedJobs, stores, failures, alerts, safety] =
    await Promise.all([
      listHeartbeats(),
      getQueueStats(),
      recentFailedJobs(),
      getStoreHealth(24),
      recentDeliveryFailures(20),
      listOpsAlerts(),
      getSendSafety(),
    ]);
  return {
    alert_rules: ALERT_RULES,
    alerts,
    failed_jobs: failedJobs,
    generated_at: new Date().toISOString(),
    global_pause: {
      paused: safety.global_paused,
      paused_at: safety.global_paused_at ?? null,
      paused_by: safety.global_paused_by ?? null,
      reason: safety.global_reason ?? null,
    },
    heartbeats,
    queues,
    recent_failures: failures,
    stores,
  };
}
