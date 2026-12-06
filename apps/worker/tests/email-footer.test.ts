import assert from "node:assert/strict";
import test from "node:test";

import {
  buildUnsubscribeFooter,
  htmlHasBrandUnsubscribe,
} from "../src/email.ts";

test("htmlHasBrandUnsubscribe detects brand button and href", () => {
  assert.equal(
    htmlHasBrandUnsubscribe(
      `<a href="https://app.example/unsubscribe?token=abc">Unsubscribe</a>`,
    ),
    true,
  );
  assert.equal(
    htmlHasBrandUnsubscribe(
      `<a href="{{unsubscribe_url}}" style="x">UNSUBSCRIBE</a>`,
    ),
    true,
  );
  assert.equal(
    htmlHasBrandUnsubscribe(`<p>Thanks for shopping with us.</p>`),
    false,
  );
});

test("buildUnsubscribeFooter uses the provided store name", () => {
  const html = buildUnsubscribeFooter(
    "https://app.example/unsubscribe?token=1",
    "AlphaMens Lab",
  );
  assert.match(html, /signed up at AlphaMens Lab/);
  assert.doesNotMatch(html, /Your store/);
  assert.match(html, /unsubscribe\?token=1/);
});
