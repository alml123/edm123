import { parseWebEnv } from "./lib/env";
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  parseWebEnv();
  // Node-only subpath — keep migrate off the main @ermes/db graph for Edge.
  const { runMigrations } = await import("@ermes/db/migrate");
  await runMigrations();
  // One-time, idempotent data step: add The Matchá's mailing address to its
  // email footers (only appends one line; never rewrites template content).
  try {
    const { ensureMatchaMailingAddressOnce } = await import("@ermes/db");
    const result = await ensureMatchaMailingAddressOnce();
    console.log("[boot] matcha mailing address", JSON.stringify(result));
  } catch (error) {
    console.error("[boot] matcha mailing address step failed", error);
  }
}
