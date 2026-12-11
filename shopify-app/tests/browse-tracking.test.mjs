import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLICK_IDENTITY_KEY,
  createBrowseTracking,
} from "../src/browse-tracking.mjs";

const TOKEN = "Zmxvdy9hYmMvMA.1900000000." + "a".repeat(32);

function harness({ href, consent = true, loggedIn = false, stored = {} }) {
  const storage = new Map(Object.entries(stored));
  const calls = [];
  let replaced = null;
  const meta = {
    getAttribute: (name) =>
      ({
        "data-product-id": "8226517582135",
        "data-product-title": "Tongkat Ali",
        "data-variant-id": "1",
        "data-customer-logged-in": loggedIn ? "true" : null,
      })[name] ?? null,
  };
  const window = {
    location: { href },
    history: { state: null, replaceState: (_s, _t, url) => (replaced = url) },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    Shopify: { customerPrivacy: { marketingAllowed: () => consent } },
  };
  const document = {
    querySelector: (sel) =>
      sel === "[data-ermes-browse-product]" ? meta : null,
  };
  const fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true };
  };
  return {
    tracking: createBrowseTracking({ window, document, fetch }),
    calls,
    storage,
    replaced: () => replaced,
  };
}

test("email click identity is kept, stripped from the URL and sent", async () => {
  const h = harness({
    href: `https://shop.test/products/tongkat?ermes_id=${TOKEN}&a=1`,
  });
  const token = h.tracking.captureClickIdentity();
  await h.tracking.track(token);
  assert.equal(h.storage.get(CLICK_IDENTITY_KEY), TOKEN);
  assert.equal(h.replaced(), "https://shop.test/products/tongkat?a=1");
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, "/apps/ermes/product/viewed");
  assert.equal(h.calls[0].body.click_token, TOKEN);
  assert.equal(h.calls[0].body.email, undefined);
});

test("anonymous visitors send nothing", async () => {
  const h = harness({ href: "https://shop.test/products/tongkat" });
  await h.tracking.track(null);
  assert.equal(h.calls.length, 0);
});

test("no marketing consent: nothing stored, nothing sent", async () => {
  const h = harness({
    href: `https://shop.test/products/tongkat?ermes_id=${TOKEN}`,
    consent: false,
  });
  h.tracking.start();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(h.storage.size, 0);
  assert.equal(h.calls.length, 0);
});

test("logged-in customers are tracked without any token", async () => {
  const h = harness({
    href: "https://shop.test/products/tongkat",
    loggedIn: true,
  });
  await h.tracking.track(null);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].body.click_token, undefined);
});

test("stored click identity is reused on later visits", async () => {
  const h = harness({
    href: "https://shop.test/products/tongkat",
    stored: { [CLICK_IDENTITY_KEY]: TOKEN },
  });
  await h.tracking.track(null);
  assert.equal(h.calls[0].body.click_token, TOKEN);
});
