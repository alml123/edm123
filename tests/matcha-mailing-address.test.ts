import assert from "node:assert/strict";
import test from "node:test";
import {
  ADDRESS,
  addAddressHtml,
  addAddressText,
} from "../scripts/add-matcha-mailing-address.mjs";

test("Mailchimp footer gets the address after the store name", () => {
  const html =
    '<td>Copyright {{store_name}}<br/><br/><span style="x">Want to change how you receive these emails?</span> <a href="{{unsubscribe_url}}">unsubscribe</a></td>';
  const [out, where] = addAddressHtml(html);
  assert.equal(where, "after store name");
  assert.ok(out.includes(`{{store_name}}<br/>${ADDRESS}<br/><br/><span`));
  assert.equal(out.replace(`<br/>${ADDRESS}`, ""), html);
});

test("other footers get a line after the unsubscribe paragraph", () => {
  const html =
    '<html><body><p>Hi</p><p><a href="{{unsubscribe_url}}">Unsubscribe</a></p><p>end</p></body></html>';
  const [out, where] = addAddressHtml(html);
  assert.equal(where, "after unsubscribe");
  assert.match(
    out,
    /Unsubscribe<\/a><\/p><p [^>]*>17B Farnham Street[^<]*<\/p><p>end/,
  );
});

test("idempotent and leaves content alone", () => {
  const [once] = addAddressHtml("<body><p>Hi</p></body>");
  const [twice, where] = addAddressHtml(once);
  assert.equal(twice, once);
  assert.equal(where, "already");
  const text = addAddressText(
    "{{store_name}}\n\nWant to change how you receive these emails?",
  );
  assert.equal(
    text,
    `{{store_name}}\n${ADDRESS}\n\nWant to change how you receive these emails?`,
  );
  assert.equal(addAddressText(text), text);
  assert.equal(addAddressText(""), "");
});

test(
  "boot step adds the Matchá address once, only to Matchá templates",
  {
    skip: process.env.TEST_DATABASE_URL
      ? false
      : "TEST_DATABASE_URL is not configured",
  },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const { getPool, ensureMatchaMailingAddressOnce, STORE_ID } =
      await import("../packages/db/dist/index.js");
    const { runMigrations } = await import("../packages/db/dist/migrate.js");
    await runMigrations();
    const pool = getPool();
    try {
      const suffix = `${Date.now()}`;
      await pool.query(
        "INSERT INTO ermes_store(id,name) VALUES($1,'Matcha') ON CONFLICT DO NOTHING",
        [STORE_ID],
      );
      const other = (
        await pool.query("SELECT id FROM ermes_store WHERE id<>$1 LIMIT 1", [
          STORE_ID,
        ])
      ).rows[0]?.id;
      const html =
        '<html><body><p>Hi</p><p><a href="{{unsubscribe_url}}">Unsubscribe</a></p></body></html>';
      await pool.query(
        "INSERT INTO email_template(id,store_id,name,subject,html_content) VALUES($1,$2,'m','s',$3)",
        [`tpl_matcha_${suffix}`, STORE_ID, html],
      );
      if (other) {
        await pool.query(
          "INSERT INTO email_template(id,store_id,name,subject,html_content) VALUES($1,$2,'o','s',$3)",
          [`tpl_other_${suffix}`, other, html],
        );
      }
      await pool.query("DELETE FROM runtime_setting WHERE key=$1", [
        "matcha_mailing_address_applied",
      ]);
      const first = await ensureMatchaMailingAddressOnce(pool);
      assert.ok("changed" in first && first.changed >= 1);
      const matcha = await pool.query(
        "SELECT html_content FROM email_template WHERE id=$1",
        [`tpl_matcha_${suffix}`],
      );
      assert.ok(matcha.rows[0].html_content.includes(ADDRESS));
      assert.equal(
        matcha.rows[0].html_content.replace(
          /<p style="[^"]*">17B Farnham Street[^<]*<\/p>/,
          "",
        ),
        html,
      );
      if (other) {
        const untouched = await pool.query(
          "SELECT html_content FROM email_template WHERE id=$1",
          [`tpl_other_${suffix}`],
        );
        assert.equal(untouched.rows[0].html_content, html);
      }
      const second = await ensureMatchaMailingAddressOnce(pool);
      assert.deepEqual(second, { skipped: "already applied" });
    } finally {
      await pool.end();
    }
  },
);
