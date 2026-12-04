import assert from "node:assert/strict";
import test from "node:test";

import { injectEmailEngagementTracking } from "../packages/core/src/email-engagement-tracking.ts";

test("injects open pixel and rewrites http links", () => {
  const html = `<html><body><a href="https://thematcha.co.nz/shop">Shop</a><a href="{{unsubscribe_url}}">Unsub</a></body></html>`;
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
});
