import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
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

test("Resend webhook Svix verify uses the raw body string (not re-serialized JSON)", () => {
  const secret = "whsec_" + Buffer.from("audit-test-secret-bytes!!").toString("base64");
  const rawBody = '{"type":"email.delivered","data":{"email_id":"x","to":["a@b.co"],"from":"s@t.co","created_at":"2026-01-01T00:00:00Z"},"created_at":"2026-01-01T00:00:00Z"}';
  const id = "msg_audit_1";
  const ts = String(Math.floor(Date.now() / 1000));
  const headers = {
    svixId: id,
    svixTimestamp: ts,
    svixSignature: sign(rawBody, secret, id, ts),
  };
  assert.equal(verifyWebhookSignature(rawBody, headers, secret, true), true);
  // Re-serialized / mutated body must fail — proves verification binds to raw bytes/string.
  const mutated = rawBody.replace("delivered", "opened");
  assert.equal(verifyWebhookSignature(mutated, headers, secret, true), false);
});

test("Resend webhook Svix rejects missing headers and stale timestamps", () => {
  const secret = "whsec_" + Buffer.from("audit-test-secret-bytes!!").toString("base64");
  const rawBody = "{}";
  assert.equal(
    verifyWebhookSignature(rawBody, {}, secret, true),
    false,
  );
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
