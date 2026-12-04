import { parseWebEnv } from "./lib/env";
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  parseWebEnv();
  // Node-only subpath — keep migrate off the main @ermes/db graph for Edge.
  const { runMigrations } = await import("@ermes/db/migrate");
  await runMigrations();
}
