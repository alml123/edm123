/**
 * The Matchá's physical mailing address in every Matchá email template footer
 * (NZ Unsolicited Electronic Messages Act / CAN-SPAM), the same way NZ/AU
 * templates carry theirs. Only one footer line is added; nothing else in a
 * template changes. Hard-scoped to the Matchá store. Idempotent: a template
 * that already contains the address is left alone.
 *
 * Runs once automatically on web boot (ensureMatchaMailingAddressOnce); a
 * runtime_setting marker stops it from re-adding an address that was later
 * removed on purpose.
 */
import type { Pool, PoolClient } from "pg";

import { getPool } from "./client.js";

export const STORE_ID = "store_56c01479c0c8482c947876cabd0f4350";
export const ADDRESS =
  "17B Farnham Street, Parnell, Auckland 1052, New Zealand";
const MARKER = "17B Farnham Street";

const ADDRESS_HTML = `<p style="margin:8px 0 0;font-size:11px;line-height:1.6;color:#888888;text-align:center;">${ADDRESS}</p>`;

/** Returns [newHtml, placement] — placement says where the line went. */
export function addAddressHtml(html: string | null): [string | null, string] {
  if (!html) return [html, "empty"];
  if (html.includes(MARKER)) return [html, "already"];

  // Mailchimp-style footer left by strip-matcha-mailing-address.mjs:
  // "{{store_name}}<br/><br/>Want to change how you receive these emails?"
  const mailchimp =
    /(\{\{store_name\}\}(?:<\/span>)?)\s*((?:<br\s*\/?>\s*){1,3})(?=(?:<span[^>]*>)?\s*Want to change)/i;
  if (mailchimp.test(html)) {
    return [
      html.replace(mailchimp, `$1<br/>${ADDRESS}<br/><br/>`),
      "after store name",
    ];
  }

  // Otherwise: directly after the paragraph/cell that holds the unsubscribe link.
  // Use the last match: the footer sits at the bottom of the email.
  const matches = [
    ...html.matchAll(/\{\{\s*unsubscribe_url\s*\}\}|\bunsubscribe\b/gi),
  ];
  const unsub = matches.length ? matches[matches.length - 1].index : -1;
  if (unsub !== -1) {
    const rest = html.slice(unsub);
    const close = rest.search(/<\/(p|td|div)>/i);
    if (close !== -1) {
      const tagEnd = unsub + close + rest.slice(close).indexOf(">") + 1;
      return [
        `${html.slice(0, tagEnd)}${ADDRESS_HTML}${html.slice(tagEnd)}`,
        "after unsubscribe",
      ];
    }
  }

  const bodyClose = html.toLowerCase().lastIndexOf("</body>");
  if (bodyClose !== -1) {
    return [
      `${html.slice(0, bodyClose)}${ADDRESS_HTML}${html.slice(bodyClose)}`,
      "end of body",
    ];
  }
  return [`${html}${ADDRESS_HTML}`, "end"];
}

export function addAddressText(text: string | null): string | null {
  if (!text || !text.trim() || text.includes(MARKER)) return text;
  const mailchimp = /(\{\{store_name\}\})\s*\n\s*\n(?=Want to change)/;
  if (mailchimp.test(text)) {
    return text.replace(mailchimp, `$1\n${ADDRESS}\n\n`);
  }
  return `${text.trimEnd()}\n\n${ADDRESS}\n`;
}

const MARKER_KEY = "matcha_mailing_address_applied";

export async function applyMatchaMailingAddress(options: {
  apply: boolean;
  pool?: Pool;
}) {
  const client: PoolClient = await (options.pool ?? getPool()).connect();
  try {
    await client.query("BEGIN");
    const templates = await client.query(
      `select id, name, html_content, text_content
         from email_template
        where store_id=$1 and deleted_at is null
        for update`,
      [STORE_ID],
    );
    const report: { template: string; placement: string }[] = [];
    for (const row of templates.rows) {
      const [html, placement] = addAddressHtml(row.html_content);
      const text = addAddressText(row.text_content);
      report.push({ template: String(row.name), placement });
      if (html === row.html_content && text === row.text_content) continue;
      await client.query(
        `update email_template
            set html_content=$2, text_content=$3, updated_at=now()
          where id=$1`,
        [row.id, html, text],
      );
    }
    const versions = await client.query(
      `select v.id, v.compiled_html, v.compiled_text
         from email_template_version v
         join email_template t on t.id=v.template_id
        where t.store_id=$1
        for update of v`,
      [STORE_ID],
    );
    let updatedVersions = 0;
    for (const row of versions.rows) {
      const [html] = addAddressHtml(row.compiled_html);
      const text = addAddressText(row.compiled_text);
      if (html === row.compiled_html && text === row.compiled_text) continue;
      await client.query(
        `update email_template_version
            set compiled_html=$2, compiled_text=$3
          where id=$1`,
        [row.id, html, text],
      );
      updatedVersions += 1;
    }
    await client.query(options.apply ? "COMMIT" : "ROLLBACK");
    return {
      changed: report.filter(
        (r) => r.placement !== "already" && r.placement !== "empty",
      ).length,
      report,
      templates: report.length,
      updatedVersions,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** One-time boot step: applies the address once per database, then never again. */
export async function ensureMatchaMailingAddressOnce(pool: Pool = getPool()) {
  const done = await pool.query("SELECT 1 FROM runtime_setting WHERE key=$1", [
    MARKER_KEY,
  ]);
  if (done.rowCount) return { skipped: "already applied" as const };
  const store = await pool.query("SELECT 1 FROM ermes_store WHERE id=$1", [
    STORE_ID,
  ]);
  if (!store.rowCount) return { skipped: "store not present" as const };
  const result = await applyMatchaMailingAddress({ apply: true, pool });
  await pool.query(
    `INSERT INTO runtime_setting(key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO NOTHING`,
    [
      MARKER_KEY,
      JSON.stringify({
        appliedAt: new Date().toISOString(),
        changed: result.changed,
        updatedVersions: result.updatedVersions,
      }),
    ],
  );
  return result;
}
