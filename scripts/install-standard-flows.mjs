#!/usr/bin/env node
/**
 * Install standard flow recipe drafts + placeholder templates (idempotent).
 * Env: DATABASE_URL
 *
 * Requires built @ermes/db: `npm run build -w @ermes/db`
 * Recipes remain draft / templates inactive until published in the UI.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createRequire } from "node:module";

const DATABASE_URL = process.env.DATABASE_URL || "";
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const root = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "..",
);
const distEntry = path.join(root, "packages/db/dist/index.js");

let getMessagingService;
try {
  const mod = await import(pathToFileURL(distEntry).href);
  getMessagingService = mod.getMessagingService;
} catch (error) {
  console.error(
    "Failed to load @ermes/db dist. Run: npm run build -w @ermes/db\n",
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
}

// Ensure DATABASE_URL is visible to the client factory.
process.env.DATABASE_URL = DATABASE_URL;
void require;

const service = getMessagingService();
const result = await service.installStandardFlowDrafts();
console.log(JSON.stringify(result, null, 2));
