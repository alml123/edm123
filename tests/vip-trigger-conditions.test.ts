import assert from "node:assert/strict";
import { test } from "node:test";

import { evaluateTriggerConditions } from "../packages/core/dist/delivery-policy.js";

const vip = {
  match: "any" as const,
  conditions: [
    {
      field: "subscriber.order_count",
      operator: "greater_than" as const,
      value: "2",
    },
    {
      field: "subscriber.total_spent",
      operator: "greater_than" as const,
      value: "499.99",
    },
  ],
};
const notVip = {
  match: "all" as const,
  conditions: [
    {
      field: "subscriber.order_count",
      operator: "less_than" as const,
      value: "3",
    },
    {
      field: "subscriber.total_spent",
      operator: "less_than" as const,
      value: "500",
    },
  ],
};
const sub = (properties: Record<string, unknown> | undefined) =>
  properties === undefined ? null : { properties };

test("VIP and non-VIP trigger conditions split every profile exactly once", () => {
  for (const [props, isVip] of [
    [{ order_count: 13, total_spent: 3117.45 }, true],
    [{ order_count: 3, total_spent: 120 }, true],
    [{ order_count: 1, total_spent: 650 }, true],
    [{ order_count: 2, total_spent: 499.99 }, false],
    [{}, false],
    [undefined, false],
  ] as const) {
    assert.equal(
      evaluateTriggerConditions(vip, sub(props as never), {}),
      isVip,
    );
    assert.equal(
      evaluateTriggerConditions(notVip, sub(props as never), {}),
      !isVip,
    );
  }
});
