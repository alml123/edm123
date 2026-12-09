import assert from "node:assert/strict";
import test from "node:test";

import {
  signClickRedirect,
  verifyClickRedirect,
} from "../packages/core/src/click-signature.ts";
import { injectEmailEngagementTracking } from "../packages/core/src/email-engagement-tracking.ts";

const base = {
  clickBaseUrl: "https://app.example/api/t/click",
  openUrl: "https://app.example/api/t/open",
  trackingKey: "idem-1",
};

test("injects open pixel and rewrites http links", () => {
  const html = `<html><body><a href="https://thematcha.co.nz/shop">Shop</a><a href="{{unsubscribe_url}}">Unsub</a></body></html>`;
  const out = injectEmailEngagementTracking(html, base);
  assert.match(out, /api\/t\/open\?k=idem-1/);
  assert.match(
    out,
    /href="https:\/\/app\.example\/api\/t\/click\?k=idem-1&amp;u=https%3A%2F%2Fthematcha\.co\.nz%2Fshop"/,
  );
  assert.match(out, /href="\{\{unsubscribe_url\}\}"/);
});

test("open pixel sits at the top of the body so Gmail clipping keeps it", () => {
  const out = injectEmailEngagementTracking(
    `<html><body style="margin:0"><p>${"x".repeat(200)}</p></body></html>`,
    base,
  );
  assert.match(
    out,
    /<body style="margin:0"><img src="https:\/\/app\.example\/api\/t\/open\?k=idem-1"/,
  );
});

test("entity-encoded query strings redirect to the real URL", () => {
  const out = injectEmailEngagementTracking(
    `<body><a href="https://shop.example/p?a=1&amp;utm_source=email">x</a></body>`,
    base,
  );
  assert.match(
    out,
    /u=https%3A%2F%2Fshop\.example%2Fp%3Fa%3D1%26utm_source%3Demail/,
  );
});

test("click URLs are signed and verifiable; tampering fails", () => {
  const secret = "s".repeat(40);
  const out = injectEmailEngagementTracking(
    `<body><a href="https://shop.example/p">x</a></body>`,
    {
      ...base,
      signClickUrl: (key, url) => signClickRedirect(secret, key, url),
    },
  );
  const href = /href="([^"]+)"/.exec(out)?.[1]?.replaceAll("&amp;", "&") ?? "";
  const params = new URL(href).searchParams;
  const k = params.get("k") ?? "";
  const u = params.get("u") ?? "";
  const s = params.get("s") ?? "";
  assert.equal(u, "https://shop.example/p");
  assert.equal(verifyClickRedirect(secret, k, u, s), true);
  assert.equal(
    verifyClickRedirect(secret, k, "https://evil.example", s),
    false,
  );
  assert.equal(verifyClickRedirect("other".repeat(10), k, u, s), false);
  assert.equal(verifyClickRedirect(secret, k, u, ""), false);
});

test("only <a>/<area> links are wrapped; <link> stylesheets are untouched", () => {
  const html = `<html><head><link href="https://fonts.googleapis.com/css?family=Playfair+Display" rel="stylesheet"></head><body><a class="btn" href="https://shop.example/p">x</a><area shape="rect" href="https://shop.example/map"></body></html>`;
  const out = injectEmailEngagementTracking(html, base);
  assert.match(
    out,
    /<link href="https:\/\/fonts\.googleapis\.com\/css\?family=Playfair\+Display"/,
  );
  assert.match(
    out,
    /<a class="btn" href="https:\/\/app\.example\/api\/t\/click/,
  );
  assert.match(
    out,
    /<area shape="rect" href="https:\/\/app\.example\/api\/t\/click/,
  );
});
