import type { Pool } from "pg";

import {
  AML_STORE_IDS,
  CUSTOMER_INACTIVE_MIN_DAYS_EXCLUSIVE,
  applyEmitLimit,
  buildCustomerInactiveEnvelope,
  buildCustomerInactiveEventId,
  decideInactiveEmit,
  type InactiveCandidate,
} from "@ermes/core";

export type InactiveScanOptions = {
  storeId: string;
  /** Exclusive lower bound; default 89 (days_since > 89). */
  minDaysExclusive?: number;
  /**
   * Inclusive upper bound for "newly lapsed" window.
   * null/undefined = all currently lapsed (no lookback cap).
   */
  maxDaysInclusive?: number | null;
  abandonSkipDays?: number;
  limit?: number | null;
  percent?: number | null;
  now?: Date;
};

export type InactiveScanRow = InactiveCandidate & {
  eventId: string;
  decision: ReturnType<typeof decideInactiveEmit>;
};

export type InactiveScanSummary = {
  storeId: string;
  shopDomain: string;
  deliveryEnabled: boolean;
  winbackFlowStatus: string | null;
  lapsedPool: number;
  afterLookback: number;
  skippedRecentAbandon: number;
  skippedAlreadyEmitted: number;
  eligibleToEmit: number;
  selected: InactiveScanRow[];
  minDaysExclusive: number;
  maxDaysInclusive: number | null;
  abandonSkipDays: number;
};

async function loadStore(pool: Pool, storeId: string) {
  const { rows } = await pool.query<{
    id: string;
    shop_domain: string;
    delivery_enabled: boolean;
  }>(
    `SELECT id, shop_domain, delivery_enabled
     FROM ermes_store WHERE id = $1`,
    [storeId],
  );
  if (!rows[0]) {
    throw new Error(`Store not found: ${storeId}`);
  }
  return rows[0];
}

export async function listInactiveCandidates(
  pool: Pool,
  options: InactiveScanOptions,
): Promise<{ shopDomain: string; candidates: InactiveCandidate[] }> {
  const store = await loadStore(pool, options.storeId);
  const minDays =
    options.minDaysExclusive ?? CUSTOMER_INACTIVE_MIN_DAYS_EXCLUSIVE;
  const now = options.now ?? new Date();

  // days_since > minDays  ⇔  last_order_at < now - minDays
  const { rows } = await pool.query<{
    email: string;
    order_count: string;
    last_order_at: string;
    days_since: string;
  }>(
    `SELECT
       lower(s.email) AS email,
       COALESCE((s.properties->>'order_count')::numeric, 0)::text AS order_count,
       s.properties->>'last_order_at' AS last_order_at,
       (EXTRACT(EPOCH FROM ($2::timestamptz - (s.properties->>'last_order_at')::timestamptz))
         / 86400.0)::text AS days_since
     FROM email_subscriber s
     WHERE s.store_id = $1
       AND s.deleted_at IS NULL
       AND s.subscribed = true
       AND COALESCE((s.properties->>'order_count')::numeric, 0) > 0
       AND s.properties ? 'last_order_at'
       AND (s.properties->>'last_order_at')::timestamptz
             < $2::timestamptz - make_interval(days => $3::int)
     ORDER BY (s.properties->>'last_order_at')::timestamptz ASC`,
    [options.storeId, now.toISOString(), minDays],
  );

  const candidates: InactiveCandidate[] = rows.map((row) => ({
    email: row.email,
    storeId: options.storeId,
    orderCount: Number(row.order_count),
    lastOrderAt: row.last_order_at,
    daysSinceLastOrder: Number(row.days_since),
  }));

  return { shopDomain: store.shop_domain, candidates };
}

export async function findRecentAbandonEmails(
  pool: Pool,
  emails: string[],
  withinDays: number,
  now: Date = new Date(),
  storeId?: string,
): Promise<Set<string>> {
  const out = new Set<string>();
  if (emails.length === 0) return out;

  // Match by recipient email in payload/context, scoped to the store when one
  // is given so another store's abandoned cart never affects this store.
  const { rows } = await pool.query<{ email: string }>(
    `SELECT DISTINCT lower(coalesce(
        payload->'payload'->>'email',
        payload->'context'->>'email',
        payload->'payload'->>'customer_email',
        payload->>'email'
      )) AS email
     FROM commerce_event
     WHERE event_type IN ('cart.abandoned', 'checkout.abandoned')
       AND received_at >= $1::timestamptz - make_interval(days => $2::int)
       AND ($4::text IS NULL OR store_id = $4)
       AND lower(coalesce(
         payload->'payload'->>'email',
         payload->'context'->>'email',
         payload->'payload'->>'customer_email',
         payload->>'email'
       )) = ANY($3::text[])`,
    [now.toISOString(), withinDays, emails, storeId ?? null],
  );
  for (const row of rows) {
    if (row.email) out.add(row.email);
  }
  return out;
}

export async function findAlreadyEmittedEventIds(
  pool: Pool,
  eventIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (eventIds.length === 0) return out;
  const { rows } = await pool.query<{ event_id: string }>(
    `SELECT event_id FROM commerce_event WHERE event_id = ANY($1::text[])`,
    [eventIds],
  );
  for (const row of rows) out.add(row.event_id);
  return out;
}

export async function scanCustomerInactive(
  pool: Pool,
  options: InactiveScanOptions,
): Promise<InactiveScanSummary> {
  const store = await loadStore(pool, options.storeId);
  const minDays =
    options.minDaysExclusive ?? CUSTOMER_INACTIVE_MIN_DAYS_EXCLUSIVE;
  const maxDays =
    options.maxDaysInclusive === undefined ? null : options.maxDaysInclusive;
  const abandonSkipDays = options.abandonSkipDays ?? 7;
  const now = options.now ?? new Date();

  const { candidates } = await listInactiveCandidates(pool, {
    ...options,
    minDaysExclusive: minDays,
    now,
  });

  const afterLookback = candidates.filter((c) =>
    maxDays == null ? true : c.daysSinceLastOrder <= maxDays,
  );

  const eventIds = afterLookback.map((c) =>
    buildCustomerInactiveEventId({
      storeId: c.storeId,
      email: c.email,
      lastOrderAt: c.lastOrderAt,
    }),
  );
  const [abandonSet, emittedSet] = await Promise.all([
    findRecentAbandonEmails(
      pool,
      afterLookback.map((c) => c.email),
      abandonSkipDays,
      now,
      store.id,
    ),
    findAlreadyEmittedEventIds(pool, eventIds),
  ]);

  const decisions: InactiveScanRow[] = [];
  let skippedRecentAbandon = 0;
  let skippedAlreadyEmitted = 0;

  for (const candidate of afterLookback) {
    const eventId = buildCustomerInactiveEventId({
      storeId: candidate.storeId,
      email: candidate.email,
      lastOrderAt: candidate.lastOrderAt,
    });
    const decision = decideInactiveEmit({
      candidate,
      recentAbandon: abandonSet.has(candidate.email),
      alreadyEmitted: emittedSet.has(eventId),
      minDaysExclusive: minDays,
      maxDaysInclusive: maxDays,
    });
    if (!decision.emit) {
      if (decision.reason === "recent_abandon") skippedRecentAbandon += 1;
      if (decision.reason === "already_emitted") skippedAlreadyEmitted += 1;
    }
    decisions.push({ ...candidate, eventId, decision });
  }

  const eligible = decisions.filter((row) => row.decision.emit);
  const selected = applyEmitLimit(eligible, {
    limit: options.limit,
    percent: options.percent,
  });

  const flow = await pool.query<{ status: string }>(
    `SELECT status::text AS status FROM email_flow
     WHERE store_id = $1 AND deleted_at IS NULL
       AND trigger_event = 'customer.inactive'
     ORDER BY updated_at DESC LIMIT 1`,
    [options.storeId],
  );

  return {
    storeId: options.storeId,
    shopDomain: store.shop_domain,
    deliveryEnabled: store.delivery_enabled,
    winbackFlowStatus: flow.rows[0]?.status ?? null,
    lapsedPool: candidates.length,
    afterLookback: afterLookback.length,
    skippedRecentAbandon,
    skippedAlreadyEmitted,
    eligibleToEmit: eligible.length,
    selected,
    minDaysExclusive: minDays,
    maxDaysInclusive: maxDays,
    abandonSkipDays,
  };
}

export async function insertCustomerInactiveEvents(
  pool: Pool,
  summary: InactiveScanSummary,
  options: { enqueue?: boolean } = {},
): Promise<{ inserted: number; skippedConflict: number; enqueued: number }> {
  let inserted = 0;
  let skippedConflict = 0;
  let enqueued = 0;

  for (const row of summary.selected) {
    if (!row.decision.emit) continue;
    const envelope = buildCustomerInactiveEnvelope({
      storeId: summary.storeId,
      shopDomain: summary.shopDomain,
      email: row.email,
      orderCount: row.orderCount,
      lastOrderAt: row.lastOrderAt,
      daysSinceLastOrder: row.daysSinceLastOrder,
    });

    const result = await pool.query<{ id: string }>(
      `INSERT INTO commerce_event(event_id, event_type, payload, source, store_id)
       VALUES ($1, $2, $3::jsonb, 'ermes', $4)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING id::text`,
      [
        envelope.eventId,
        envelope.type,
        JSON.stringify(envelope),
        summary.storeId,
      ],
    );

    if (!result.rows[0]) {
      skippedConflict += 1;
      continue;
    }
    inserted += 1;

    if (options.enqueue) {
      const { sendJob, queueNames } = await import("@ermes/core");
      await sendJob(
        queueNames.processCommerceEvent,
        { commerceEventId: result.rows[0].id },
        {
          singletonKey: result.rows[0].id,
          singletonSeconds: 60,
          retryLimit: 10,
          retryDelay: 30,
          retryBackoff: true,
        },
      );
      enqueued += 1;
    }
  }

  return { inserted, skippedConflict, enqueued };
}

export function resolveAmlStoreId(market: string): string {
  const key = market.trim().toLowerCase();
  if (key === "nz" || key === AML_STORE_IDS.nz) return AML_STORE_IDS.nz;
  if (key === "au" || key === AML_STORE_IDS.au) return AML_STORE_IDS.au;
  if (key.startsWith("store_")) return key;
  throw new Error(`Unknown market/store: ${market}`);
}
