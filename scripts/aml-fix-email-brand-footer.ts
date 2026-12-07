/**
 * Hotfix AML email brand: Shopify CDN header logo + From AlphaMens Lab.
 * NZ/AU templates stay store-scoped (hard isolation).
 * Note: HTML top logo ≠ inbox sender avatar (BIMI/Gravatar) — see store docs.
 *
 * Usage:
 *   DATABASE_URL=… npx tsx scripts/aml-fix-email-brand-footer.ts
 */
import { getPool } from "../packages/db/src/client.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";

/** NZ Files CDN wordmark (AU may later swap to AU Files for hard isolation). */
const LOGO_URL =
  process.env.AML_EMAIL_LOGO_URL ??
  "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/Alphamens_Lab__logo_2.pdf.webp?v=1785828854";

const OLD_LOGO_SNIPPETS = [
  "aml-email-logo-mark.png",
  "Alphamens_Lab__logo_2.pdf.avif",
  "email_logo_url",
];

async function main() {
  const pool = getPool();

  // 1) Replace logo src on AML store templates (Welcome/Cart/Checkout/Win-back).
  const templates = await pool.query(
    `SELECT id, name, store_id, html_content
     FROM email_template
     WHERE deleted_at IS NULL
       AND store_id = ANY($1::text[])
       AND (
         name ILIKE 'NZ · %' OR name ILIKE 'AU · %'
       )`,
    [[NZ, AU]],
  );

  let patched = 0;
  for (const row of templates.rows) {
    let html = String(row.html_content ?? "");
    const before = html;
    // Swap any <img ... src="...logo..."> used in the header for the mark PNG.
    html = html.replace(
      /(<img\b[^>]*\bsrc=")([^"]+)("[^>]*\balt="AlphaMens Lab"[^>]*>)/gi,
      `$1${LOGO_URL}$3`,
    );
    html = html.replace(
      /(<img\b[^>]*\balt="AlphaMens Lab"[^>]*\bsrc=")([^"]+)(")/gi,
      `$1${LOGO_URL}$3`,
    );
    for (const snip of OLD_LOGO_SNIPPETS) {
      if (html.includes(snip) && html.includes("<img")) {
        html = html.replace(
          new RegExp(
            `(src=")[^"]*${snip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^"]*(")`,
            "gi",
          ),
          `$1${LOGO_URL}$2`,
        );
      }
    }
    if (html === before) continue;
    await pool.query(
      `UPDATE email_template
       SET html_content = $2, updated_at = NOW()
       WHERE id = $1`,
      [row.id, html],
    );
    // Keep published compiled HTML in sync when present.
    await pool.query(
      `UPDATE email_template_version v
       SET compiled_html = $2
       FROM email_template t
       WHERE t.id = $1
         AND t.published_version_id = v.id`,
      [row.id, html],
    );
    patched += 1;
    console.log(
      JSON.stringify({
        action: "logo_patched",
        id: row.id,
        name: row.name,
        store_id: row.store_id,
      }),
    );
  }

  // 2) Brand From display name → AlphaMens Lab (keep store isolation via senderEmail).
  for (const storeId of [NZ, AU]) {
    const store = await pool.query(
      `SELECT id, merchant FROM ermes_store WHERE id = $1`,
      [storeId],
    );
    const merchant = (store.rows[0]?.merchant ?? {}) as Record<string, unknown>;
    const next = {
      ...merchant,
      storeName: "AlphaMens Lab",
      senderName: "AlphaMens Lab",
      logoUrl: LOGO_URL,
    };
    await pool.query(
      `UPDATE ermes_store SET merchant = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [storeId, JSON.stringify(next)],
    );
    console.log(
      JSON.stringify({
        action: "sender_patched",
        storeId,
        senderName: next.senderName,
        senderEmail: next.senderEmail ?? merchant.senderEmail,
        logoUrl: LOGO_URL,
      }),
    );
  }

  // 3) Runtime fallback sender (legacy path) — do not invent AU here.
  await pool.query(
    `INSERT INTO runtime_setting (key, value, updated_at)
     VALUES ('email_sender_name', to_jsonb($1::text), NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    ["AlphaMens Lab"],
  );
  await pool.query(
    `INSERT INTO runtime_setting (key, value, updated_at)
     VALUES ('email_logo_url', to_jsonb($1::text), NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [LOGO_URL],
  );

  console.log(
    JSON.stringify({
      done: true,
      logoUrl: LOGO_URL,
      templatesPatched: patched,
      templateCandidates: templates.rows.length,
    }),
  );

  await pool.end();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await getPool().end();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
