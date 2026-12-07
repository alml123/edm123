import assert from "node:assert/strict";
import { after, test } from "node:test";

import {
  createStore,
  getDb,
  getPool,
  MessagingService,
  primaryStoreId,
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

test(
  "email brand context never borrows another store's logo",
  { skip },
  async () => {
    await runMigrations();
    const service = new MessagingService(getDb());
    const primary = await primaryStoreId();
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const matcha = await createStore({ name: `Matcha ${suffix}` });
    const own = await createStore({ name: `Own ${suffix}` });
    await getPool().query(`UPDATE ermes_store SET merchant=$2 WHERE id=$1`, [
      matcha.id,
      { storeName: "The Matchá", logoUrl: "" },
    ]);
    await getPool().query(`UPDATE ermes_store SET merchant=$2 WHERE id=$1`, [
      own.id,
      { storeName: "Own", logoUrl: "https://cdn.example/own.png" },
    ]);
    const runtime = {
      ...(await service.getRuntimeSettings()),
      emailLogoUrl: "https://cdn.example/aml.png",
    };

    const primaryContext = await service.getEmailTemplateBrandContext(
      runtime,
      primary,
    );
    const primaryRow = (
      await getPool().query("SELECT merchant FROM ermes_store WHERE id=$1", [
        primary,
      ])
    ).rows[0];
    assert.equal(
      primaryContext.email_logo_url,
      primaryRow?.merchant?.logoUrl || "https://cdn.example/aml.png",
    );

    const matchaContext = await service.getEmailTemplateBrandContext(
      runtime,
      matcha.id,
    );
    assert.equal(matchaContext.email_logo_url, "");
    assert.equal(matchaContext.store_name, "The Matchá");

    const ownContext = await service.getEmailTemplateBrandContext(
      runtime,
      own.id,
    );
    assert.equal(ownContext.email_logo_url, "https://cdn.example/own.png");
  },
);
