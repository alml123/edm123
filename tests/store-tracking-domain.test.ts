import assert from "node:assert/strict";
import { after, test } from "node:test";

import { merchantSettingsSchema } from "../packages/core/dist/installation.js";
import {
  createStore,
  getPool,
  listStoreTrackingHosts,
  saveStoreMerchant,
  storeLinkBaseUrl,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
}
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

after(async () => {
  if (databaseUrl) {
    await getPool().end();
  }
});

const merchant = {
  logoUrl: "",
  senderEmail: "hello@thematcha.example",
  senderName: "The Matchá",
  storeName: "The Matchá",
  storefrontUrl: "https://thematcha.example",
  timezone: "Pacific/Auckland",
};

test("tracking domain accepts an HTTPS origin only", () => {
  assert.equal(
    merchantSettingsSchema.safeParse({
      ...merchant,
      trackingBaseUrl: "https://email.thematcha.example",
    }).success,
    true,
  );
  for (const bad of [
    "http://email.thematcha.example",
    "https://email.thematcha.example/path",
    "https://email.thematcha.example/?q=1",
  ]) {
    assert.equal(
      merchantSettingsSchema.safeParse({ ...merchant, trackingBaseUrl: bad })
        .success,
      false,
      bad,
    );
  }
  assert.equal(merchantSettingsSchema.safeParse(merchant).success, true);
});

test(
  "store emails use the branded tracking domain when set",
  { skip },
  async () => {
    await runMigrations();
    process.env.APP_URL = "https://app.example/";
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const branded = await createStore({ name: `Branded ${suffix}` });
    const plain = await createStore({ name: `Plain ${suffix}` });
    await saveStoreMerchant(branded.id, {
      ...merchant,
      trackingBaseUrl: `https://email-${suffix.replace("_", "-")}.example`,
    });
    await saveStoreMerchant(plain.id, merchant);

    assert.equal(
      await storeLinkBaseUrl(branded.id),
      `https://email-${suffix.replace("_", "-")}.example`,
    );
    assert.equal(await storeLinkBaseUrl(plain.id), "https://app.example");
    assert.ok(
      (await listStoreTrackingHosts()).includes(
        `email-${suffix.replace("_", "-")}.example`,
      ),
    );
  },
);
