import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { getPool } from "./client.js";

const MIGRATION_LOCK_KEY_1 = 17815779;
const MIGRATION_LOCK_KEY_2 = 17819586;

// The drizzle SQL folder isn't traced into the web app's Next standalone bundle, so we
// resolve it from a few known runtime locations. Both Docker images copy it to
// /app/packages/db/drizzle (== <cwd>/packages/db/drizzle); the module-relative path
// covers the worker layout and local dev.
function resolveMigrationsFolder(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    resolve(process.cwd(), "packages/db/drizzle"),
    resolve(dirname(fileURLToPath(import.meta.url)), "../drizzle"),
  ].filter((path): path is string => Boolean(path));
  return (
    candidates.find((path) => existsSync(path)) ??
    candidates[candidates.length - 1]
  );
}

// Apply pending migrations under a pg advisory lock so concurrent app boots (web +
// worker) don't race. Idempotent and safe to run on every startup. Does NOT close the
// pool — long-lived servers keep using it; the CLI closes it itself.
export async function runMigrations(): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  const db = drizzle(client);

  await client.query("select pg_advisory_lock($1, $2)", [
    MIGRATION_LOCK_KEY_1,
    MIGRATION_LOCK_KEY_2,
  ]);
  try {
    await migrate(db, { migrationsFolder: resolveMigrationsFolder() });
    console.log("[db:migrate] migrations complete");
  } finally {
    try {
      await client.query("select pg_advisory_unlock($1, $2)", [
        MIGRATION_LOCK_KEY_1,
        MIGRATION_LOCK_KEY_2,
      ]);
    } finally {
      client.release();
    }
  }
}

export interface MigrationStatus {
  expected: number;
  applied: number;
  latest_expected: string | null;
  latest_applied: string | null;
  pending: string[];
  error?: string;
}

/** Compare the bundled migration journal with what the database applied. */
export async function getMigrationStatus(): Promise<MigrationStatus> {
  let entries: { tag: string; when: number }[] = [];
  try {
    const journal = JSON.parse(
      readFileSync(
        resolve(resolveMigrationsFolder(), "meta/_journal.json"),
        "utf8",
      ),
    ) as { entries?: { tag: string; when: number }[] };
    entries = journal.entries ?? [];
  } catch (error) {
    return {
      applied: 0,
      error: `journal unreadable: ${error instanceof Error ? error.message : String(error)}`,
      expected: 0,
      latest_applied: null,
      latest_expected: null,
      pending: [],
    };
  }
  try {
    const { rows } = await getPool().query(
      `SELECT count(*)::int AS n, max(created_at)::text AS last
       FROM drizzle.__drizzle_migrations`,
    );
    const applied = Number(rows[0]?.n ?? 0);
    const last = rows[0]?.last ? Number(rows[0].last) : 0;
    return {
      applied,
      expected: entries.length,
      latest_applied: entries.find((entry) => entry.when === last)?.tag ?? null,
      latest_expected: entries.at(-1)?.tag ?? null,
      pending: entries
        .filter((entry) => entry.when > last)
        .map((entry) => entry.tag),
    };
  } catch (error) {
    return {
      applied: 0,
      error: error instanceof Error ? error.message : String(error),
      expected: entries.length,
      latest_applied: null,
      latest_expected: entries.at(-1)?.tag ?? null,
      pending: entries.map((entry) => entry.tag),
    };
  }
}
