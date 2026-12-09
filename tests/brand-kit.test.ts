import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  createStore,
  getDb,
  getPool,
  getStoreBrandKit,
  MessagingService,
  readSavedStoreBrandKit,
  saveStoreBrandKit,
} from "../packages/db/dist/index.js";
import { runMigrations } from "../packages/db/dist/migrate.js";
import {
  DEFAULT_BRAND_KIT,
  normalizeBrandKit,
  renderHandlebarsTemplate,
} from "../packages/core/dist/index.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not configured";

const suffix = `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
let service: MessagingService;
let matchaId = "";
let auId = "";

const matchaKit = {
  ...DEFAULT_BRAND_KIT,
  primary_color: "#1F3D2B",
  accent_color: "#B9A88C",
  heading_font: "cormorant-garamond",
  button_radius: 0,
  tagline: "Ceremonial grade, quietly made.",
  instagram_url: "https://instagram.com/thematcha",
};

before(async () => {
  if (!databaseUrl) return;
  await runMigrations();
  service = new MessagingService(getDb());
  matchaId = (
    await createStore({
      name: "Kit Matcha",
      shopDomain: `kit-matcha-${suffix}.myshopify.com`,
    })
  ).id;
  auId = (
    await createStore({
      name: "Kit AU",
      shopDomain: `kit-au-${suffix}.myshopify.com`,
    })
  ).id;
});

after(async () => {
  if (databaseUrl) await getPool().end();
});

test("normalizeBrandKit falls back field by field", () => {
  const kit = normalizeBrandKit({
    primary_color: "#ABCDEF",
    accent_color: "red",
    button_radius: 999,
  });
  assert.equal(kit.primary_color, "#ABCDEF");
  assert.equal(kit.accent_color, DEFAULT_BRAND_KIT.accent_color);
  assert.equal(kit.button_radius, DEFAULT_BRAND_KIT.button_radius);
});

test("brand kit is saved per store and never leaks", { skip }, async () => {
  assert.equal(await readSavedStoreBrandKit(matchaId), null);
  await saveStoreBrandKit(matchaId, matchaKit);
  assert.equal((await getStoreBrandKit(matchaId)).primary_color, "#1F3D2B");
  assert.equal(await readSavedStoreBrandKit(auId), null);
  assert.deepEqual(await getStoreBrandKit(auId), DEFAULT_BRAND_KIT);
});

test("invalid brand kit is rejected", { skip }, async () => {
  await assert.rejects(
    saveStoreBrandKit(matchaId, { ...matchaKit, primary_color: "green" }),
  );
  await assert.rejects(
    saveStoreBrandKit(matchaId, { ...matchaKit, unknown_field: 1 }),
  );
  await assert.rejects(
    saveStoreBrandKit(matchaId, {
      ...matchaKit,
      instagram_url: "http://insecure.example",
    }),
  );
  // Failed saves leave the stored kit unchanged.
  assert.equal((await getStoreBrandKit(matchaId)).primary_color, "#1F3D2B");
});

test("render context adds brand_* vars per store only", { skip }, async () => {
  const matcha = await service.getEmailTemplateBrandContext(matchaId);
  const au = await service.getEmailTemplateBrandContext(auId);
  assert.equal(matcha.brand_primary_color, "#1F3D2B");
  assert.equal(matcha.brand_button_radius, "0px");
  assert.match(matcha.brand_heading_font, /Cormorant/);
  assert.equal(au.brand_primary_color, DEFAULT_BRAND_KIT.primary_color);
  assert.equal(au.brand_tagline, "");
  // Existing keys are untouched.
  assert.equal(typeof matcha.store_name, "string");
  assert.ok("email_logo_url" in matcha);

  const html = renderHandlebarsTemplate(
    '<a style="background:{{brand_primary_color}}">{{brand_tagline}}</a>',
    matcha,
  );
  assert.equal(
    html,
    '<a style="background:#1F3D2B">Ceremonial grade, quietly made.</a>',
  );
  // A template that does not use brand vars renders exactly as before.
  const plain = "<p>Hi {{store_name}}</p>";
  assert.equal(
    renderHandlebarsTemplate(plain, matcha),
    renderHandlebarsTemplate(plain, { store_name: matcha.store_name }),
  );
});
