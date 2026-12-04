import assert from "node:assert/strict";
import test from "node:test";

import {
  injectEmailEngagementTracking,
  signClickRedirect,
  verifyClickRedirect,
} from "../packages/core/src/email-engagement-tracking.ts";

const secret = "synthetic-click-signing-secret-for-tests";

test("injects open pixel and signed click redirects", () => {
  const html = `<html><body><a href="https://thematcha.co.nz/shop">Shop</a><a href="{{unsubscribe_url}}">Unsub</a></body></html>`;
  const out = injectEmailEngagementTracking(html, {
    clickBaseUrl: "https://app.example/api/t/click",
    openUrl: "https://app.example/api/t/open",
    signingSecret: secret,
    trackingKey: "idem-1",
  });
  assert.match(out, /api\/t\/open\?k=idem-1/);
  const expectedSig = signClickRedirect(
    secret,
    "idem-1",
    "https://thematcha.co.nz/shop",
  );
  assert.match(
    out,
    new RegExp(
      `href="https://app\\.example/api/t/click\\?k=idem-1&u=https%3A%2F%2Fthematcha\\.co\\.nz%2Fshop&s=${expectedSig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`,
    ),
  );
  assert.match(out, /href="\{\{unsubscribe_url\}\}"/);
});

test("click redirect HMAC rejects missing, tampered u, and tampered k", () => {
  const key = "delivery/1";
  const url = "https://shop.example/path";
  const good = signClickRedirect(secret, key, url);
  assert.equal(verifyClickRedirect(secret, key, url, good), true);
  assert.equal(verifyClickRedirect(secret, key, url, ""), false);
  assert.equal(
    verifyClickRedirect(secret, key, "https://evil.example/", good),
    false,
  );
  assert.equal(verifyClickRedirect(secret, "other-key", url, good), false);
  assert.equal(verifyClickRedirect(secret, key, url, good + "x"), false);
});
