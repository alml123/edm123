import "dotenv/config";

import * as Sentry from "@sentry/node";
import pino from "pino";

import { runShopifyTick } from "@ermes/shopify";
import { installationRow, recordHeartbeat, runtimeVersion } from "@ermes/db";
import { stopBoss } from "@ermes/core";

import { registerWorkers } from "./processors.js";
import { parseWorkerEnv } from "./runtime/env.js";

const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  name: "ermes-worker",
});

const env = parseWorkerEnv();

if (env.SENTRY_DSN) {
  Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });
}

logger.info("worker started");

await registerWorkers(logger);
let shopifyBusy = false;
async function syncShopify() {
  if (shopifyBusy) return;
  shopifyBusy = true;
  try {
    const row = await installationRow();
    if (row.shop_domain && row.credentials.shopifyClientSecret)
      await runShopifyTick();
  } catch {
    logger.warn("Shopify sync tick failed; retrying automatically");
  } finally {
    shopifyBusy = false;
  }
}
const shopifyTimer = setInterval(() => void syncShopify(), 15_000);
void syncShopify();

// Heartbeat for the admin health page: version + liveness every 30s.
const startedAt = new Date();
async function heartbeat() {
  try {
    await recordHeartbeat({
      info: { pid: process.pid, node: process.version },
      service: "worker",
      startedAt,
      version: runtimeVersion(),
    });
  } catch {
    logger.warn("heartbeat write failed");
  }
}
void heartbeat();
const heartbeatTimer = setInterval(() => void heartbeat(), 30_000);

async function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "worker stopping");
  clearInterval(shopifyTimer);
  clearInterval(heartbeatTimer);
  await stopBoss();
  process.exit(0);
}

process.on("SIGINT", (signal) => void shutdown(signal));
process.on("SIGTERM", (signal) => void shutdown(signal));
