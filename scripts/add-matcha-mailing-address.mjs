/**
 * Manual entry point for the Matchá mailing-address footer step. The same step
 * now runs automatically once on web boot (packages/db/src/matcha-mailing-address.ts).
 *
 * Usage (from a host with DATABASE_URL):
 *   node scripts/add-matcha-mailing-address.mjs           # preview only
 *   node scripts/add-matcha-mailing-address.mjs --apply   # write changes
 */
import { fileURLToPath } from "node:url";

export {
  ADDRESS,
  STORE_ID,
  addAddressHtml,
  addAddressText,
} from "../packages/db/dist/matcha-mailing-address.js";

async function main() {
  const apply = process.argv.includes("--apply");
  const { applyMatchaMailingAddress } =
    await import("../packages/db/dist/matcha-mailing-address.js");
  const { getPool } = await import("../packages/db/dist/client.js");
  const result = await applyMatchaMailingAddress({ apply });
  console.table(result.report);
  console.log(
    JSON.stringify(
      {
        mode: apply ? "applied" : "dry run (nothing written; add --apply)",
        templates: result.templates,
        changed: result.changed,
        updatedVersions: result.updatedVersions,
      },
      null,
      2,
    ),
  );
  await getPool().end();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
