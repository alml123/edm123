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
