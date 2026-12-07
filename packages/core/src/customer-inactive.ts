import type { CommerceEventEnvelope } from "./events.js";

/** Aligns with AML / Matchá Win-back trigger_conditions: days_since > 89. */
export const CUSTOMER_INACTIVE_MIN_DAYS_EXCLUSIVE = 89;

export const AML_STORE_IDS = {
  nz: "store_legacy_primary",
  au: "store_9ed8cf180f344320b8366d1f5a4dfb46",
} as const;

export type InactiveCandidate = {
  email: string;
  storeId: string;
  orderCount: number;
  lastOrderAt: string;
  daysSinceLastOrder: number;
};

export type InactiveEmitDecision =
  | { emit: true; eventId: string }
  | {
      emit: false;
      reason:
        | "not_lapsed"
        | "outside_lookback"
        | "recent_abandon"
        | "already_emitted"
        | "over_limit";
    };

export function daysSinceLastOrder(
  lastOrderAt: string | Date,
  now: Date = new Date(),
): number {
  const date =
    lastOrderAt instanceof Date ? lastOrderAt : new Date(String(lastOrderAt));
  if (Number.isNaN(date.getTime())) {
    return Number.NaN;
  }
  return (now.getTime() - date.getTime()) / (24 * 60 * 60 * 1000);
}

/** Lapsed for Win-back gate: orders > 0 and days_since_last_order > 89. */
export function isInactiveEligible(input: {
  orderCount: number;
  daysSinceLastOrder: number;
  minDaysExclusive?: number;
  maxDaysInclusive?: number | null;
}): boolean {
  const minDays =
    input.minDaysExclusive ?? CUSTOMER_INACTIVE_MIN_DAYS_EXCLUSIVE;
  if (!(input.orderCount > 0)) return false;
  if (!Number.isFinite(input.daysSinceLastOrder)) return false;
  if (!(input.daysSinceLastOrder > minDays)) return false;
  if (
    input.maxDaysInclusive != null &&
    !(input.daysSinceLastOrder <= input.maxDaysInclusive)
  ) {
    return false;
  }
  return true;
}

/**
 * Deterministic event id: one emit per store + email + last-order day.
 * Re-orders that create a new last_order_at unlock a new id (reentry-friendly).
 */
export function buildCustomerInactiveEventId(input: {
  storeId: string;
  email: string;
  lastOrderAt: string | Date;
}): string {
  const email = String(input.email).trim().toLowerCase();
  const date =
    input.lastOrderAt instanceof Date
      ? input.lastOrderAt
      : new Date(String(input.lastOrderAt));
  const day = Number.isNaN(date.getTime())
    ? "unknown"
    : date.toISOString().slice(0, 10);
  return `customer.inactive:${input.storeId}:${email}:${day}`;
}

export function applyEmitLimit<T>(
  rows: T[],
  options: { limit?: number | null; percent?: number | null },
): T[] {
  let next = rows;
  if (options.percent != null && options.percent > 0 && options.percent < 100) {
    const n = Math.max(1, Math.floor((rows.length * options.percent) / 100));
    next = rows.slice(0, n);
  }
  if (options.limit != null && options.limit >= 0) {
    next = next.slice(0, options.limit);
  }
  return next;
}

export function buildCustomerInactiveEnvelope(input: {
  storeId: string;
  shopDomain: string;
  email: string;
  orderCount: number;
  lastOrderAt: string;
  daysSinceLastOrder: number;
  occurredAt?: Date;
}): CommerceEventEnvelope {
  const occurredAt = input.occurredAt ?? new Date();
  const eventId = buildCustomerInactiveEventId({
    storeId: input.storeId,
    email: input.email,
    lastOrderAt: input.lastOrderAt,
  });
  const customer = {
    days_since_last_order: Math.floor(input.daysSinceLastOrder),
    orders_count: input.orderCount,
    last_order_at: input.lastOrderAt,
  };
  return {
    eventId,
    type: "customer.inactive",
    occurredAt: occurredAt.toISOString(),
    source: "ermes",
    context: {
      email: input.email,
      store_id: input.storeId,
      storeId: input.storeId,
      shop_domain: input.shopDomain,
      shop: input.shopDomain,
      customer,
    },
    payload: {
      email: input.email,
      store_id: input.storeId,
      shop_domain: input.shopDomain,
      customer,
      last_order_at: input.lastOrderAt,
      order_count: input.orderCount,
    },
  };
}

export function decideInactiveEmit(input: {
  candidate: InactiveCandidate;
  recentAbandon: boolean;
  alreadyEmitted: boolean;
  minDaysExclusive?: number;
  maxDaysInclusive?: number | null;
}): InactiveEmitDecision {
  if (
    !isInactiveEligible({
      orderCount: input.candidate.orderCount,
      daysSinceLastOrder: input.candidate.daysSinceLastOrder,
      minDaysExclusive: input.minDaysExclusive,
      maxDaysInclusive: input.maxDaysInclusive,
    })
  ) {
    const max = input.maxDaysInclusive;
    if (
      max != null &&
      input.candidate.daysSinceLastOrder > (input.minDaysExclusive ?? 89) &&
      input.candidate.daysSinceLastOrder > max
    ) {
      return { emit: false, reason: "outside_lookback" };
    }
    return { emit: false, reason: "not_lapsed" };
  }
  if (input.recentAbandon) {
    return { emit: false, reason: "recent_abandon" };
  }
  if (input.alreadyEmitted) {
    return { emit: false, reason: "already_emitted" };
  }
  return {
    emit: true,
    eventId: buildCustomerInactiveEventId({
      storeId: input.candidate.storeId,
      email: input.candidate.email,
      lastOrderAt: input.candidate.lastOrderAt,
    }),
  };
}
