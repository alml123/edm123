/**
 * One-shot: remove Mailchimp "Our mailing address is: {{store_url}}"
 * footer lines from The Matchá email templates + compiled versions.
 *
 * Hard-scoped to store_56c01479… only.
 *
 * Usage (from a host with DATABASE_URL, or via railway ssh into web):
 *   node scripts/strip-matcha-mailing-address.mjs
 */
import pg from "pg";

const STORE_ID = "store_56c01479c0c8482c947876cabd0f4350";

function stripHtml(html) {
  if (!html) return html;
  let out = html;
  out = out.replace(
    /(?:<br\s*\/?>\s*){0,2}Our mailing address is:\s*(?:<br\s*\/?>\s*)?(?:\{\{store_url\}\}|https?:\/\/thematcha\.co\.nz\/?|<a[^>]*>[\s\S]*?<\/a>)\s*(?:<br\s*\/?>\s*){0,2}/gi,
    "",
  );
  out = out.replace(
    /Our mailing address is:\s*(?:\{\{store_url\}\}|https?:\/\/thematcha\.co\.nz\/?|[^\n<]*)/gi,
    "",
  );
  out = out.replace(
    /(?:<br\s*\/?>\s*){0,2}<span[^>]*>\s*<\/span>\s*(?:<br\s*\/?>\s*)?<span[^>]*>\s*\{\{store_url\}\}\s*<\/span>\s*(?:<br\s*\/?>\s*){0,2}/gi,
    "",
  );
  out = out.replace(
    /(\{\{store_name\}\}(?:<\/span>)?)\s*(?:<br\s*\/?>\s*){1,3}(?:<span[^>]*>\s*\{\{store_url\}\}\s*<\/span>\s*(?:<br\s*\/?>\s*){0,2}|\{\{store_url\}\}\s*(?:<br\s*\/?>\s*){0,2})(?=(?:<span[^>]*>)?\s*Want to change)/gi,
    "$1<br/><br/>",
  );
  out = out.replace(
    /(\{\{store_name\}\}(?:<\/span>)?)(?=<span[^>]*>Want to change)/g,
    "$1<br/><br/>",
  );
  out = out.replace(
    /(<br\s*\/?>\{\{store_name\}\})(Want to change)/g,
    "$1<br/><br/>$2",
  );
  return out;
}

function stripText(text) {
  if (!text) return text;
  let out = text;
  out = out.replace(
    /Our mailing address is:\s*(?:\*\|LIST_ADDRESS\|\*|\*\|LIST:ADDRESSLINE\|\*|\*\|HTML:LIST_ADDRESS\|\*|\{\{store_url\}\}|https?:\/\/thematcha\.co\.nz\/?)[ \t]*/gi,
    "",
  );
  out = out.replace(/Our mailing address is:[^\n]*/gi, "");
  out = out.replace(/\n\{\{store_url\}\}\n(?=Want to change)/gi, "\n");
  out = out.replace(
    /\nhttps?:\/\/thematcha\.co\.nz\/?\n(?=Want to change)/gi,
    "\n",
  );
  out = out.replace(/(\{\{store_name\}\})\s*(Want to change)/g, "$1\n\n$2");
  out = out.replace(/\n{3,}/g, "\n\n");
  return out;
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query("BEGIN");

const templates = await client.query(
  `select id, html_content, text_content
   from email_template
   where store_id=$1 and deleted_at is null
   for update`,
  [STORE_ID],
);

let updatedTemplates = 0;
for (const row of templates.rows) {
  const html = stripHtml(row.html_content);
  const text = stripText(row.text_content);
  if (html === row.html_content && text === row.text_content) continue;
  if (/mailing address/i.test(html) || /mailing address/i.test(text ?? "")) {
    throw new Error(`mailing address still present in template ${row.id}`);
  }
  await client.query(
    `update email_template
     set html_content=$2, text_content=$3, updated_at=now()
     where id=$1`,
    [row.id, html, text],
  );
  updatedTemplates += 1;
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
  const html = stripHtml(row.compiled_html);
  const text = stripText(row.compiled_text);
  if (html === row.compiled_html && text === row.compiled_text) continue;
  if (/mailing address/i.test(html) || /mailing address/i.test(text ?? "")) {
    throw new Error(`mailing address still present in version ${row.id}`);
  }
  await client.query(
    `update email_template_version
     set compiled_html=$2, compiled_text=$3
     where id=$1`,
    [row.id, html, text],
  );
  updatedVersions += 1;
}

const leftover = await client.query(
  `select count(*)::int as n from email_template
   where store_id=$1 and deleted_at is null
     and (html_content ilike '%mailing address%'
       or coalesce(text_content,'') ilike '%mailing address%')`,
  [STORE_ID],
);
if (leftover.rows[0].n > 0) {
  await client.query("ROLLBACK");
  throw new Error(`leftover mailing address rows: ${leftover.rows[0].n}`);
}

await client.query("COMMIT");
console.log(
  JSON.stringify(
    {
      ok: true,
      storeId: STORE_ID,
      updatedTemplates,
      updatedVersions,
    },
    null,
    2,
  ),
);
await client.end();
