import assert from "node:assert/strict";
import test from "node:test";

import {
  injectEmailEngagementTracking,
  signClickRedirect,
  verifyClickRedirect,
} from "../packages/core/src/email-engagement-tracking.ts";

test("injects open pixel and rewrites http links", () => {
  const html = `<html><body><a href="https://thematcha.co.nz/shop">Shop</a><a href="{{unsubscribe_url}}">Unsub</a><a href="https://fonts.googleapis.com/css?family=x">font</a></body></html>`;
  const out = injectEmailEngagementTracking(html, {
    clickBaseUrl: "https://app.example/api/t/click",
    openUrl: "https://app.example/api/t/open",
    trackingKey: "idem-1",
  });
  assert.match(out, /api\/t\/open\?k=idem-1/);
  assert.match(
    out,
    /href="https:\/\/app\.example\/api\/t\/click\?k=idem-1&u=https%3A%2F%2Fthematcha\.co\.nz%2Fshop"/,
  );
  assert.match(out, /href="\{\{unsubscribe_url\}\}"/);
  assert.match(out, /href="https:\/\/fonts\.googleapis\.com\/css\?family=x"/);
});

test("signs click redirects when signingSecret provided", () => {
  const secret = "test-secret";
  const html = `<html><body><a href="https://alphamenslab.co.nz/cart">Cart</a></body></html>`;
  const out = injectEmailEngagementTracking(html, {
    clickBaseUrl: "https://app.example/api/t/click",
    openUrl: "https://app.example/api/t/open",
    signingSecret: secret,
    trackingKey: "idem-2",
  });
  const expected = signClickRedirect(
    secret,
    "idem-2",
    "https://alphamenslab.co.nz/cart",
  );
  assert.match(out, new RegExp(`s=${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.equal(
    verifyClickRedirect(secret, "idem-2", "https://alphamenslab.co.nz/cart", expected),
    true,
  );
  assert.equal(
    verifyClickRedirect(secret, "idem-2", "https://evil.example/", expected),
    false,
  );
});
