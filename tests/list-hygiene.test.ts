import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  checkDomain,
  classifySubscriber,
  createStore,
  getDb,
  getListHygieneRuns,
  getPool,
  MessagingService,
  releaseListHygieneSuppression,
  runListHygiene,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const day = 86_400_000;
const now = new Date("2026-12-11T00:00:00Z");
const ago = (days: number) =>
  new Date(now.getTime() - days * day).toISOString();
const row = (over: Record<string, unknown> = {}) => ({
  email: "a@ok.co.nz",
  last_order_at: null,
  delivered: 0,
  first_delivered_at: null,
  last_engaged_at: null,
  delivered_since_engaged: 0,
  ...over,
});

test("classifySubscriber rules", () => {
  assert.equal(
    classifySubscriber(row({ email: "bad@nodot" }), "ok", now),
    "invalid",
  );
  assert.equal(
    classifySubscriber(row({ email: "x@gmial.com" }), "ok", now),
    "typo_domain",
  );
  assert.equal(classifySubscriber(row(), "dead", now), "dead_domain");
  assert.equal(classifySubscriber(row(), "unknown", now), null);
  // Never engaged: needs 6 delivered and the first >= 90 days ago.
  const never = { delivered: 6, first_delivered_at: ago(120) };
  assert.equal(classifySubscriber(row(never), "ok", now), "never_engaged");
  assert.equal(
    classifySubscriber(row({ ...never, delivered: 5 }), "ok", now),
    null,
  );
  assert.equal(
    classifySubscriber(
      row({ ...never, first_delivered_at: ago(30) }),
      "ok",
      now,
    ),
    null,
  );
  // Recent buyer protected from engagement rules, not from dead domain.
  const buyer = { ...never, last_order_at: ago(100) };
  assert.equal(classifySubscriber(row(buyer), "ok", now), null);
  assert.equal(classifySubscriber(row(buyer), "dead", now), "dead_domain");
  // Dormant: engaged > 365 days ago and 6+ delivered since.
  const dormant = {
    delivered: 20,
    last_engaged_at: ago(400),
    delivered_since_engaged: 6,
  };
  assert.equal(classifySubscriber(row(dormant), "ok", now), "dormant");
  assert.equal(
    classifySubscriber(
      row({ ...dormant, last_engaged_at: ago(200) }),
      "ok",
      now,
    ),
    null,
  );
});

test("checkDomain: only definite DNS answers mark a domain dead", async () => {
  const err = (code: string) => Object.assign(new Error(code), { code });
  const resolver = (mx: () => Promise<unknown>, a: () => Promise<unknown>) => ({
    resolveMx: mx as never,
    resolve4: a as never,
    resolve6: a as never,
  });
  assert.equal(
    await checkDomain(
      "gmail.com",
      resolver(
        () => {
          throw err("ENOTFOUND");
        },
        async () => [],
      ),
    ),
    "ok",
  );
  assert.equal(
    await checkDomain(
      "gone.example",
      resolver(
        async () => {
          throw err("ENOTFOUND");
        },
        async () => {
          throw err("ENOTFOUND");
        },
      ),
    ),
    "dead",
  );
  assert.equal(
    await checkDomain(
      "nullmx.example",
      resolver(
        async () => [{ exchange: "", priority: 0 }],
        async () => ["1.2.3.4"],
      ),
    ),
    "dead",
  );
  assert.equal(
    await checkDomain(
      "aonly.example",
      resolver(
        async () => {
          throw err("ENODATA");
        },
        async () => ["1.2.3.4"],
      ),
    ),
    "ok",
  );
  assert.equal(
    await checkDomain(
      "flaky.example",
      resolver(
        async () => {
          throw err("ETIMEOUT");
        },
        async () => [],
      ),
    ),
    "unknown",
  );
});

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
let service: MessagingService;
let nz: { id: string };
let au: { id: string };
let nzFlow: string;
let auFlow: string;

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  nz = await createStore({
    name: "LH NZ",
    shopDomain: `lh-nz-${suffix}.myshopify.com`,
  });
  au = await createStore({
    name: "LH AU",
    shopDomain: `lh-au-${suffix}.myshopify.com`,
  });
  const flows = await service.createEmailFlows([
    {
      id: `flow_lh_nz_${suffix}`,
      name: "NZ",
      reentry_mode: "always",
      status: "active",
      steps: [],
      store_id: nz.id,
      trigger_event: "customer.created",
      trigger_delay_hours: 0,
    },
    {
      id: `flow_lh_au_${suffix}`,
      name: "AU",
      reentry_mode: "always",
      status: "active",
      steps: [],
      store_id: au.id,
      trigger_event: "customer.created",
      trigger_delay_hours: 0,
    },
  ]);
  nzFlow = String(flows[0].id);
  auFlow = String(flows[1].id);
});

after(async () => {
  if (databaseUrl) await getPool().end();
});

let seq = 0;
async function deliver(
  flowId: string,
  email: string,
  count: number,
  daysAgo: number,
) {
  const runId = `emrun_lh_${suffix}_${++seq}`;
  await getPool().query(
    `INSERT INTO email_flow_run(id, flow_id, store_id, subscriber_email, context, started_at)
     SELECT $1, $2, store_id, $3, '{}'::jsonb, now() FROM email_flow WHERE id=$2`,
    [runId, flowId, email],
  );
  for (let i = 0; i < count; i++) {
    const ev = await service.logEmailEvent({
      event_type: "delivered",
      flow_run_id: runId,
      message_id: `msg_lh_${suffix}_${seq}_${i}`,
      provider_event_id: `lh-del-${suffix}-${seq}-${i}`,
      subscriber_email: email,
    });
    await getPool().query("UPDATE email_event SET created_at=$2 WHERE id=$1", [
      String(ev.id),
      new Date(Date.now() - (daysAgo - i) * day).toISOString(),
    ]);
  }
  return runId;
}

test(
  "runListHygiene: preview, apply, isolation, restore, release",
  { skip },
  async () => {
    const e = (name: string) => `${name}-${suffix}@ok.co.nz`;
    const dead = `dead-${suffix}@gone-${suffix}.example`;
    const typo = `typo-${suffix}@gmial.com`;
    await service.createEmailSubscribers([
      { email: e("keep"), store_id: nz.id, subscribed: true },
      { email: e("never"), store_id: nz.id, subscribed: true },
      { email: dead, store_id: nz.id, subscribed: true },
      { email: typo, store_id: nz.id, subscribed: true },
      // Same never-engaged pattern, but in AU: AU mail must not count for NZ.
      { email: e("never"), store_id: au.id, subscribed: true },
    ]);
    await deliver(nzFlow, e("never"), 6, 150);
    await deliver(auFlow, e("keep"), 6, 150); // AU only: NZ has no history
    const check = async (domain: string) =>
      domain.startsWith("gone-") ? ("dead" as const) : ("ok" as const);

    const preview = await runListHygiene({
      storeId: nz.id,
      apply: false,
      checkDomain: check,
    });
    assert.equal(preview.applied, false);
    assert.equal(preview.counts.never_engaged, 1);
    assert.equal(preview.counts.dead_domain, 1);
    assert.equal(preview.counts.typo_domain, 1);
    assert.equal(preview.total, 3);
    const { rows: none } = await getPool().query(
      "SELECT 1 FROM message_suppression WHERE store_id=$1",
      [nz.id],
    );
    assert.equal(none.length, 0, "preview must not write");

    const run = await runListHygiene({
      storeId: nz.id,
      apply: true,
      checkDomain: check,
    });
    assert.equal(run.total, 3);
    const nzState = await service.getSuppressionState(
      e("never"),
      "marketing",
      nz.id,
    );
    assert.equal(nzState.allowed, false);
    const auState = await service.getSuppressionState(
      e("never"),
      "marketing",
      au.id,
    );
    assert.equal(auState.allowed, true, "NZ cleanup never touches AU");
    const keep = await service.getSuppressionState(
      e("keep"),
      "marketing",
      nz.id,
    );
    assert.equal(keep.allowed, true);
    const { rows: subs } = await getPool().query(
      "SELECT count(*)::int n FROM email_subscriber WHERE store_id=$1 AND deleted_at IS NULL",
      [nz.id],
    );
    assert.equal(subs[0].n, 4, "nobody deleted");
    assert.ok((await getListHygieneRuns())[nz.id]);

    // Second run: nothing new.
    const again = await runListHygiene({
      storeId: nz.id,
      apply: true,
      checkDomain: check,
    });
    assert.equal(again.total, 0);

    // A person restores the typo address: never re-suppressed.
    await service.clearSuppression(typo, "manual", nz.id);
    const afterRestore = await runListHygiene({
      storeId: nz.id,
      apply: true,
      checkDomain: check,
    });
    assert.equal(afterRestore.counts.typo_domain, 0);

    // An order lifts engagement-based suppression, but not dead-domain.
    assert.equal(await releaseListHygieneSuppression(nz.id, e("never")), 1);
    assert.equal(await releaseListHygieneSuppression(nz.id, dead), 0);
    assert.equal(
      (await service.getSuppressionState(e("never"), "marketing", nz.id))
        .allowed,
      true,
    );
    // Released rows can be re-evaluated later (still never engaged → back).
    const reeval = await runListHygiene({
      storeId: nz.id,
      apply: true,
      checkDomain: check,
    });
    assert.equal(reeval.counts.never_engaged, 1);
    assert.equal(
      (await service.getSuppressionState(e("never"), "marketing", nz.id))
        .allowed,
      false,
    );
  },
);

test("safety: a rule over 25% of the list is blocked", { skip }, async () => {
  const store = await createStore({
    name: "LH Big",
    shopDomain: `lh-big-${suffix}.myshopify.com`,
  });
  const list = Array.from({ length: 40 }, (_, i) => ({
    email: `p${i}-${suffix}@gone-${suffix}.example`,
    store_id: store.id,
    subscribed: true,
  }));
  await service.createEmailSubscribers(list);
  const run = await runListHygiene({
    storeId: store.id,
    apply: true,
    checkDomain: async () => "dead",
  });
  assert.deepEqual(run.blocked, ["dead_domain"]);
  assert.equal(run.total, 0);
  const { rows } = await getPool().query(
    "SELECT 1 FROM message_suppression WHERE store_id=$1",
    [store.id],
  );
  assert.equal(rows.length, 0);
});
