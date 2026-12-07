import assert from "node:assert/strict";
import test from "node:test";

import {
  buildUnsubscribeFooter,
  ensureTextUnsubscribe,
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

test("htmlHasBrandUnsubscribe ignores stale links from the old provider", () => {
  const url = "https://app.example/unsubscribe?token=tok_ABC-123_x";
  assert.equal(
    htmlHasBrandUnsubscribe(
      `<a href="https://manage.kmail-lists.com/subscriptions/unsubscribe?a=1">Unsubscribe</a>`,
      url,
    ),
    false,
  );
  assert.equal(
    htmlHasBrandUnsubscribe(
      `<a href="https://app.example/unsubscribe?token&#x3D;tok_ABC-123_x">Unsubscribe</a>`,
      url,
    ),
    true,
  );
});

test("buildUnsubscribeFooter links the store and escapes the URL", () => {
  const html = buildUnsubscribeFooter(
    "https://app.example/unsubscribe?token=a&b",
    "The Matchá",
    "https://thematcha.example",
  );
  assert.match(html, /href="https:\/\/thematcha\.example"/);
  assert.match(html, /token=a&amp;b/);
});

test("ensureTextUnsubscribe appends the opt-out link once", () => {
  const url = "https://app.example/unsubscribe?token=t1";
  const text = ensureTextUnsubscribe("Hello", url, "Alpha Mens Lab");
  assert.match(
    text ?? "",
    /Unsubscribe: https:\/\/app\.example\/unsubscribe\?token=t1/,
  );
  assert.equal(ensureTextUnsubscribe(text, url, "Alpha Mens Lab"), text);
  assert.equal(ensureTextUnsubscribe(undefined, url), undefined);
});

test("ProviderSendError marks only temporary failures as retryable", async () => {
  const { ProviderSendError } = await import("../src/email.ts");
  assert.equal(new ProviderSendError("rate", 429).retryable, true);
  assert.equal(new ProviderSendError("down", 503).retryable, true);
  assert.equal(new ProviderSendError("timeout", null).retryable, true);
  assert.equal(new ProviderSendError("bad from", 422).retryable, false);
  assert.equal(new ProviderSendError("auth", 401).retryable, false);
});
