/**
 * Publish Matchá theme soft-dismiss bridge (Auckland calendar day).
 *
 * Requires DATABASE_URL (Ermes) so shopifyClientForStore can mint an Admin token.
 * Matchá app scopes currently omit write_themes — if upsert fails with access denied,
 * use Theme editor / Shopify CLI with a staff token that can edit the live theme, or
 * run `shopify app deploy --config matcha` to ship tip soft-dismiss-day permanently.
 *
 * Usage:
 *   DATABASE_URL=… npx tsx scripts/matcha-publish-teaser-soft-dismiss.ts
 *   DATABASE_URL=… npx tsx scripts/matcha-publish-teaser-soft-dismiss.ts --dry-run
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { shopifyClientForStore } from "../packages/shopify/src/client.ts";

const MATCHA_STORE_ID = "store_56c01479c0c8482c947876cabd0f4350";
const ASSET_FILENAME = "assets/ermes-teaser-soft-dismiss.js";
const LIQUID_SNIPPET = `<script src="{{ 'ermes-teaser-soft-dismiss.js' | asset_url }}" defer></script>`;

const dryRun = process.argv.includes("--dry-run");

const assetSource = readFileSync(
  resolve("scripts/matcha-ermes-teaser-soft-dismiss.js"),
  "utf8",
);

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is required (Ermes Postgres with sealed Shopify creds)",
    );
  }

  const client = await shopifyClientForStore(MATCHA_STORE_ID);
  const profile = await client.profile();
  console.log(
    JSON.stringify(
      {
        shop: profile.shop.myshopifyDomain,
        scopes: profile.scopes,
        hasWriteThemes: profile.scopes.includes("write_themes"),
        dryRun,
      },
      null,
      2,
    ),
  );

  const themes = await client.graphql(`query MatchaThemes {
    themes(first: 20) {
      nodes { id name role }
    }
  }`);
  const main =
    themes.themes?.nodes?.find((t: { role: string }) => t.role === "MAIN") ||
    themes.themes?.nodes?.[0];
  if (!main?.id) throw new Error("No MAIN theme found for Matchá");
  console.log("theme", main);

  if (dryRun) {
    console.log({
      wouldUpsert: ASSET_FILENAME,
      bytes: assetSource.length,
      liquidHint: LIQUID_SNIPPET,
    });
    return;
  }

  if (!profile.scopes.includes("write_themes")) {
    throw new Error(
      "Matchá app token lacks write_themes. Upload assets/ermes-teaser-soft-dismiss.js via Theme editor, add the liquid snippet to layout/theme.liquid, publish; or run shopify app deploy --config matcha.",
    );
  }

  const upsert = await client.graphql(
    `mutation UpsertThemeFiles($themeId: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) {
      themeFilesUpsert(themeId: $themeId, files: $files) {
        upsertedThemeFiles { filename }
        userErrors { field message }
      }
    }`,
    {
      themeId: main.id,
      files: [
        {
          filename: ASSET_FILENAME,
          body: { type: "TEXT", value: assetSource },
        },
      ],
    },
  );
  const errors = upsert.themeFilesUpsert?.userErrors || [];
  if (errors.length) {
    throw new Error(`themeFilesUpsert errors: ${JSON.stringify(errors)}`);
  }
  console.log("upserted", upsert.themeFilesUpsert?.upsertedThemeFiles);

  // Ensure theme.liquid includes the bridge (read → patch → upsert if missing).
  const read = await client.graphql(
    `query ReadThemeLiquid($themeId: ID!) {
      theme(id: $themeId) {
        files(filenames: ["layout/theme.liquid"]) {
          nodes {
            filename
            body {
              ... on OnlineStoreThemeFileBodyText { content }
            }
          }
        }
      }
    }`,
    { themeId: main.id },
  );
  const liquidNode = read.theme?.files?.nodes?.[0];
  const liquid = liquidNode?.body?.content as string | undefined;
  if (!liquid) {
    console.warn(
      "Could not read layout/theme.liquid; asset uploaded — add script tag manually.",
    );
    return;
  }
  if (liquid.includes("ermes-teaser-soft-dismiss.js")) {
    console.log(
      "layout/theme.liquid already includes ermes-teaser-soft-dismiss.js",
    );
    return;
  }
  if (!liquid.includes("</body>")) {
    throw new Error(
      "layout/theme.liquid has no </body> to inject script before",
    );
  }
  const patched = liquid.replace("</body>", `  ${LIQUID_SNIPPET}\n</body>`);
  const liquidUpsert = await client.graphql(
    `mutation UpsertThemeLiquid($themeId: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) {
      themeFilesUpsert(themeId: $themeId, files: $files) {
        upsertedThemeFiles { filename }
        userErrors { field message }
      }
    }`,
    {
      themeId: main.id,
      files: [
        {
          filename: "layout/theme.liquid",
          body: { type: "TEXT", value: patched },
        },
      ],
    },
  );
  const liquidErrors = liquidUpsert.themeFilesUpsert?.userErrors || [];
  if (liquidErrors.length) {
    throw new Error(
      `theme.liquid upsert errors: ${JSON.stringify(liquidErrors)}`,
    );
  }
  console.log("injected script into layout/theme.liquid");
  console.log(
    "Done. Soft-dismiss bridge is on MAIN. Verify: dismiss → other page → teaser only.",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
