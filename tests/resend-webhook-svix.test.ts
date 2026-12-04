import assert from "node:assert/strict";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { verifyWebhookSignature } from "../apps/web/src/lib/resend-svix.ts";

function sign(rawBody: string, secret: string, id: string, ts: string) {
  const key = Buffer.from(
    secret.startsWith("whsec_") ? secret.slice(6) : secret,
    "base64",
  );
  const digest = createHmac("sha256", key)
    .update(`${id}.${ts}.${rawBody}`)
    .digest("base64");
  return `v1,${digest}`;
}

const secret =
  "whsec_" + Buffer.from("audit-test-secret-bytes!!").toString("base64");
const rawBody =
  '{"type":"email.delivered","data":{"email_id":"x","to":["a@b.co"],"from":"s@t.co","created_at":"2026-01-01T00:00:00Z"},"created_at":"2026-01-01T00:00:00Z"}';

test("Resend webhook Svix verify uses the raw body string (not re-serialized JSON)", () => {
  const id = "msg_audit_1";
  const ts = String(Math.floor(Date.now() / 1000));
  const headers = {
    svixId: id,
    svixTimestamp: ts,
    svixSignature: sign(rawBody, secret, id, ts),
  };
  assert.equal(verifyWebhookSignature(rawBody, headers, secret, true), true);
  const mutated = rawBody.replace("delivered", "opened");
  assert.equal(verifyWebhookSignature(mutated, headers, secret, true), false);
});

test("Resend webhook Svix rejects missing headers", () => {
  assert.equal(verifyWebhookSignature(rawBody, {}, secret, true), false);
  const id = "msg_missing";
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign(rawBody, secret, id, ts);
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      { svixTimestamp: ts, svixSignature: sig },
      secret,
      true,
    ),
    false,
  );
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      { svixId: id, svixSignature: sig },
      secret,
      true,
    ),
    false,
  );
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      { svixId: id, svixTimestamp: ts },
      secret,
      true,
    ),
    false,
  );
});

test("Resend webhook Svix rejects expired timestamps (>300s)", () => {
  const id = "msg_stale";
  const ts = String(Math.floor(Date.now() / 1000) - 10_000);
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      {
        svixId: id,
        svixTimestamp: ts,
        svixSignature: sign(rawBody, secret, id, ts),
      },
      secret,
      true,
    ),
    false,
  );
});

test("Resend webhook Svix rejects wrong secret", () => {
  const id = "msg_wrong_secret";
  const ts = String(Math.floor(Date.now() / 1000));
  const wrong =
    "whsec_" + Buffer.from("totally-different-secret!!").toString("base64");
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      {
        svixId: id,
        svixTimestamp: ts,
        svixSignature: sign(rawBody, secret, id, ts),
      },
      wrong,
      true,
    ),
    false,
  );
});

test("Resend webhook Svix accepts multi-signature header during key rotation", () => {
  const id = "msg_rotate";
  const ts = String(Math.floor(Date.now() / 1000));
  const oldSecret =
    "whsec_" + Buffer.from("old-rotation-secret-bytes").toString("base64");
  const newSecret =
    "whsec_" + Buffer.from("new-rotation-secret-bytes").toString("base64");
  const oldSig = sign(rawBody, oldSecret, id, ts);
  const newSig = sign(rawBody, newSecret, id, ts);
  // Header carries both generations; verifier with the new secret matches one entry.
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      {
        svixId: id,
        svixTimestamp: ts,
        svixSignature: `${oldSig} ${newSig}`,
      },
      newSecret,
      true,
    ),
    true,
  );
  assert.equal(
    verifyWebhookSignature(
      rawBody,
      {
        svixId: id,
        svixTimestamp: ts,
        svixSignature: `${oldSig} ${newSig}`,
      },
      oldSecret,
      true,
    ),
    true,
  );
});

test("resend-svix uses timingSafeEqual and whsec_ base64 decoding", () => {
  const source = readFileSync(
    new URL("../apps/web/src/lib/resend-svix.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /timingSafeEqual/);
  assert.match(source, /whsec_/);
  assert.match(source, /base64/);

  // Behavioral check: decoded whsec_ key participates in HMAC equality.
  const id = "msg_whsec";
  const ts = String(Math.floor(Date.now() / 1000));
  const headers = {
    svixId: id,
    svixTimestamp: ts,
    svixSignature: sign(rawBody, secret, id, ts),
  };
  assert.equal(verifyWebhookSignature(rawBody, headers, secret, true), true);

  const key = Buffer.from(secret.slice(6), "base64");
  const expected = createHmac("sha256", key)
    .update(`${id}.${ts}.${rawBody}`)
    .digest("base64");
  const actual = headers.svixSignature.slice(3);
  assert.equal(
    timingSafeEqual(Buffer.from(expected), Buffer.from(actual)),
    true,
  );
});
