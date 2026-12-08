/**
 * One-shot: add The Matchá's physical mailing address to every Matchá email
 * template footer (NZ Unsolicited Electronic Messages Act / CAN-SPAM), the
 * same way NZ/AU templates carry theirs. Only the footer gains one line; the
 * rest of each template is untouched. Idempotent: templates that already
 * contain the address are skipped.
 *
 * Hard-scoped to store_56c01479… only. Dry run by default.
 *
 * Usage (from a host with DATABASE_URL, or via railway ssh into web):
 *   node scripts/add-matcha-mailing-address.mjs           # preview only
 *   node scripts/add-matcha-mailing-address.mjs --apply   # write changes
 */
import { fileURLToPath } from "node:url";

export const STORE_ID = "store_56c01479c0c8482c947876cabd0f4350";
export const ADDRESS =
  "17B Farnham Street, Parnell, Auckland 1052, New Zealand";
const MARKER = "17B Farnham Street";

const ADDRESS_HTML = `<p style="margin:8px 0 0;font-size:11px;line-height:1.6;color:#888888;text-align:center;">${ADDRESS}</p>`;

/** Returns [newHtml, placement] — placement says where the line went. */
export function addAddressHtml(html) {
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

export function addAddressText(text) {
  if (!text || !text.trim() || text.includes(MARKER)) return text;
  const mailchimp = /(\{\{store_name\}\})\s*\n\s*\n(?=Want to change)/;
  if (mailchimp.test(text)) {
    return text.replace(mailchimp, `$1\n${ADDRESS}\n\n`);
  }
  return `${text.trimEnd()}\n\n${ADDRESS}\n`;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("BEGIN");

  const templates = await client.query(
    `select id, name, html_content, text_content
     from email_template
     where store_id=$1 and deleted_at is null
     for update`,
    [STORE_ID],
  );

  const report = [];
  for (const row of templates.rows) {
    const [html, placement] = addAddressHtml(row.html_content);
    const text = addAddressText(row.text_content);
    report.push({ template: row.name, placement });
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

  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.table(report);
  console.log(
    JSON.stringify(
      {
        mode: apply ? "applied" : "dry run (nothing written; add --apply)",
        storeId: STORE_ID,
        templates: report.length,
        changed: report.filter((r) => r.placement !== "already").length,
        updatedVersions,
      },
      null,
      2,
    ),
  );
  await client.end();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
