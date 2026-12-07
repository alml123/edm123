#!/usr/bin/env node
/**
 * Retired: this script merged every shop's orders onto every store's
 * subscribers with the same email (cross-store leak).
 *
 * Use the store-scoped recompute instead. It runs nightly in the worker
 * (scanInactiveBuyers, 03:15 UTC) and from the admin action, via
 * MessagingService.recomputeSubscriberSpend({ storeId }).
 */
console.error(
  "backfill-subscriber-spend.mjs is retired (it leaked orders across stores). " +
    "Use MessagingService.recomputeSubscriberSpend({ storeId }) per store.",
);
process.exit(1);
