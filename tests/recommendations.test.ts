import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  affinityHandlesFromPurchases,
  collectPurchasedHandles,
  emptySignals,
  excludePurchasedFromCollections,
  goalHandlesFromSignals,
  normalizePopupGoal,
  recommendWelcomeCollections,
  recommendWinbackCollections,
  type CatalogCollection,
} from "../packages/core/dist/recommendations.js";

function catalog(): CatalogCollection[] {
  return [
    {
      handle: "best-sellers",
      title: "Best Sellers",
      why: "why",
      url: "https://example.com/collections/best-sellers",
      products: [
        product("nac"),
        product("tongkat"),
        product("creatine"),
        product("berberine"),
      ],
    },
    {
      handle: "longevity-wellness",
      title: "Longevity",
      why: "why",
      url: "https://example.com/collections/longevity-wellness",
      products: [product("nac"), product("nmn"), product("magnesium")],
    },
    {
      handle: "mens-vitality",
      title: "Vitality",
      why: "why",
      url: "https://example.com/collections/mens-vitality",
      products: [product("tongkat"), product("shilajit")],
    },
    {
      handle: "metabolic-health",
      title: "Metabolic",
      why: "why",
      url: "https://example.com/collections/metabolic-health",
      products: [product("berberine"), product("inositol")],
    },
    {
      handle: "performance-muscle",
      title: "Performance",
      why: "why",
      url: "https://example.com/collections/performance-muscle",
      products: [product("creatine"), product("turkesterone")],
    },
  ];
}

function product(handle: string) {
  return {
    title: handle,
    handle,
    url: `https://example.com/products/${handle}`,
    image: `https://example.com/${handle}.jpg`,
    priceLabel: "From NZ$10",
  };
}

describe("recommendations rules + affinity", () => {
  it("maps last-order NAC to longevity affinity", () => {
    assert.deepEqual(affinityHandlesFromPurchases(["nac"]), [
      "longevity-wellness",
    ]);
  });

  it("excludes purchased handles from recommendation rows", () => {
    const filtered = excludePurchasedFromCollections(catalog(), ["nac"]);
    const longevity = filtered.find((c) => c.handle === "longevity-wellness");
    assert.ok(longevity);
    assert.equal(
      longevity.products.some((p) => p.handle === "nac"),
      false,
    );
    assert.ok(longevity.products.some((p) => p.handle === "nmn"));
  });

  it("win-back prefers related goal collection and drops purchased SKUs", () => {
    const signals = {
      ...emptySignals(),
      purchasedHandles: collectPurchasedHandles([
        {
          product_url: "https://alphamenslab.co.nz/products/nac",
          sku: "ALMLNAC",
        },
      ]),
      purchasedSkus: ["ALMLNAC"],
    };
    const recs = recommendWinbackCollections(catalog(), signals, 2);
    assert.equal(recs[0]?.handle, "longevity-wellness");
    assert.equal(
      recs.flatMap((c) => c.products.map((p) => p.handle)).includes("nac"),
      false,
    );
  });

  it("welcome falls back to goal defaults without browse/tag signals", () => {
    const recs = recommendWelcomeCollections(catalog(), emptySignals(), 3);
    assert.deepEqual(
      recs.map((c) => c.handle),
      ["best-sellers", "metabolic-health", "performance-muscle"],
    );
  });

  it("welcome uses readable tag/goal signals when present", () => {
    const handles = goalHandlesFromSignals({
      ...emptySignals(),
      tags: ["klaviyo:opaque", "metabolic-support"],
      goals: ["performance"],
    });
    assert.ok(handles.includes("metabolic-health"));
    assert.ok(handles.includes("performance-muscle"));
  });

  it("ignores opaque klaviyo tags alone", () => {
    assert.deepEqual(
      goalHandlesFromSignals({
        ...emptySignals(),
        tags: ["klaviyo:ABC", "klaviyo:XYZ"],
      }),
      [],
    );
  });

  it("maps NZ popup goal labels to collection handles", () => {
    assert.equal(
      normalizePopupGoal("Energy & Longevity")?.handle,
      "longevity-wellness",
    );
    assert.equal(
      normalizePopupGoal("Strength & Performance")?.handle,
      "performance-muscle",
    );
    assert.equal(normalizePopupGoal("Men’s Vitality")?.handle, "mens-vitality");
    assert.equal(
      normalizePopupGoal("Women’s Wellness")?.handle,
      "metabolic-health",
    );
    assert.equal(
      normalizePopupGoal("womens-wellness")?.handle,
      "metabolic-health",
    );
  });

  it("welcome personalizes from popup goal handle", () => {
    const recs = recommendWelcomeCollections(
      catalog(),
      {
        ...emptySignals(),
        goals: ["longevity-wellness"],
      },
      2,
    );
    assert.equal(recs[0]?.handle, "longevity-wellness");
  });
});
