#!/usr/bin/env npx tsx
/**
 * AML · emit customer.inactive for Win-back (NZ-first).
 *
 * Defaults to --dry-run. Does NOT enable delivery or activate flows.
 *
 * Examples:
 *   npx tsx scripts/aml-emit-customer-inactive.ts --store nz --dry-run
 *   npx tsx scripts/aml-emit-customer-inactive.ts --store nz --dry-run --lookback-days 7
 *   npx tsx scripts/aml-emit-customer-inactive.ts --store nz --limit 25 --enqueue
 *
 * AU is supported via --store au but should stay dry-run / unscheduled until NZ is proven.
 */
import pg from "pg";

import {
  insertCustomerInactiveEvents,
  resolveAmlStoreId,
  scanCustomerInactive,
} from "../packages/db/src/customer-inactive.ts";

function argValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx < 0) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const storeArg = argValue("--store") ?? "nz";
  const storeId = resolveAmlStoreId(storeArg);
  const dryRun = !hasFlag("--enqueue") && !hasFlag("--write");
  const lookbackRaw = argValue("--lookback-days");
  const lookbackDays =
    lookbackRaw === "all" || lookbackRaw === "0"
      ? null
      : Number(lookbackRaw ?? "7");
  const minDays = Number(argValue("--min-days") ?? "89");
  const limitRaw = argValue("--limit");
  const limit = limitRaw != null ? Number(limitRaw) : dryRun ? null : 50;
  const percentRaw = argValue("--percent");
  const percent = percentRaw != null ? Number(percentRaw) : null;
  const abandonSkipDays = Number(argValue("--abandon-skip-days") ?? "7");
  const enqueue = hasFlag("--enqueue");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const maxDaysInclusive =
      lookbackDays == null ? null : minDays + lookbackDays;

    const summary = await scanCustomerInactive(pool, {
      storeId,
      minDaysExclusive: minDays,
      maxDaysInclusive,
      abandonSkipDays,
      limit,
      percent,
    });

    const report = {
      mode: dryRun ? "dry-run" : enqueue ? "write+enqueue" : "write",
      storeId: summary.storeId,
      shopDomain: summary.shopDomain,
      deliveryEnabled: summary.deliveryEnabled,
      winbackFlowStatus: summary.winbackFlowStatus,
      gate: {
        minDaysExclusive: summary.minDaysExclusive,
        maxDaysInclusive: summary.maxDaysInclusive,
        abandonSkipDays: summary.abandonSkipDays,
        limit,
        percent,
      },
      counts: {
        lapsedPool: summary.lapsedPool,
        afterLookback: summary.afterLookback,
        skippedRecentAbandon: summary.skippedRecentAbandon,
        skippedAlreadyEmitted: summary.skippedAlreadyEmitted,
        eligibleToEmit: summary.eligibleToEmit,
        selected: summary.selected.length,
      },
      safety: {
        note:
          "Draft Win-back + delivery_enabled=false ⇒ processCommerceEvent will not send mail",
        sampleEventIds: summary.selected.slice(0, 5).map((row) => row.eventId),
      },
    };

    console.log(JSON.stringify(report, null, 2));

    if (dryRun) {
      console.log(
        "\nDry-run only. Pass --write to insert commerce_event rows; --enqueue to also queue processCommerceEvent.",
      );
      return;
    }

    if (summary.deliveryEnabled) {
      throw new Error(
        "Refusing to write: store delivery_enabled=true (safety). Disable delivery first.",
      );
    }

    const result = await insertCustomerInactiveEvents(pool, summary, {
      enqueue,
    });
    console.log(JSON.stringify({ wrote: result }, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
