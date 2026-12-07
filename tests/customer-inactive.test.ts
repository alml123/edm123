import assert from "node:assert/strict";
import test from "node:test";

import {
  applyEmitLimit,
  buildCustomerInactiveEnvelope,
  buildCustomerInactiveEventId,
  decideInactiveEmit,
  isInactiveEligible,
  commerceEventEnvelopeSchema,
} from "../packages/core/dist/index.js";

test("inactive eligibility matches Win-back gate days_since > 89 and orders > 0", () => {
  assert.equal(
    isInactiveEligible({ orderCount: 1, daysSinceLastOrder: 89 }),
    false,
  );
  assert.equal(
    isInactiveEligible({ orderCount: 1, daysSinceLastOrder: 89.1 }),
    true,
  );
  assert.equal(
    isInactiveEligible({ orderCount: 0, daysSinceLastOrder: 120 }),
    false,
  );
  assert.equal(
    isInactiveEligible({
      orderCount: 2,
      daysSinceLastOrder: 100,
      maxDaysInclusive: 96,
    }),
    false,
  );
  assert.equal(
    isInactiveEligible({
      orderCount: 2,
      daysSinceLastOrder: 95,
      maxDaysInclusive: 96,
    }),
    true,
  );
});

test("event id is stable per store+email+last-order day (reentry friendly)", () => {
  const a = buildCustomerInactiveEventId({
    storeId: "store_legacy_primary",
    email: "Ada@Example.com",
    lastOrderAt: "2025-01-15T10:00:00.000Z",
  });
  const b = buildCustomerInactiveEventId({
    storeId: "store_legacy_primary",
    email: "ada@example.com",
    lastOrderAt: "2025-01-15T23:00:00.000Z",
  });
  const c = buildCustomerInactiveEventId({
    storeId: "store_legacy_primary",
    email: "ada@example.com",
    lastOrderAt: "2025-06-01T00:00:00.000Z",
  });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(
    a,
    /^customer\.inactive:store_legacy_primary:ada@example.com:2025-01-15$/,
  );
});

test("envelope carries nested customer fields for trigger_conditions", () => {
  const envelope = buildCustomerInactiveEnvelope({
    storeId: "store_legacy_primary",
    shopDomain: "alphamenslabnz.myshopify.com",
    email: "buyer@example.com",
    orderCount: 3,
    lastOrderAt: "2025-01-01T00:00:00.000Z",
    daysSinceLastOrder: 120.7,
  });
  const parsed = commerceEventEnvelopeSchema.parse(envelope);
  assert.equal(parsed.source, "ermes");
  assert.equal(parsed.type, "customer.inactive");
  assert.equal(
    (parsed.context.customer as { days_since_last_order: number })
      .days_since_last_order,
    120,
  );
  assert.equal(
    (parsed.context.customer as { orders_count: number }).orders_count,
    3,
  );
  assert.equal(parsed.context.store_id, "store_legacy_primary");
});

test("decideInactiveEmit skips abandon and duplicates", () => {
  const candidate = {
    email: "a@b.com",
    storeId: "store_legacy_primary",
    orderCount: 1,
    lastOrderAt: "2025-01-01T00:00:00.000Z",
    daysSinceLastOrder: 100,
  };
  assert.equal(
    decideInactiveEmit({
      candidate,
      recentAbandon: true,
      alreadyEmitted: false,
    }).emit,
    false,
  );
  assert.equal(
    decideInactiveEmit({
      candidate,
      recentAbandon: false,
      alreadyEmitted: true,
    }).emit,
    false,
  );
  const ok = decideInactiveEmit({
    candidate,
    recentAbandon: false,
    alreadyEmitted: false,
  });
  assert.equal(ok.emit, true);
});

test("applyEmitLimit supports percent then hard cap", () => {
  const rows = Array.from({ length: 100 }, (_, i) => i);
  assert.deepEqual(applyEmitLimit(rows, { percent: 10 }), rows.slice(0, 10));
  assert.deepEqual(
    applyEmitLimit(rows, { percent: 10, limit: 3 }),
    rows.slice(0, 3),
  );
});
