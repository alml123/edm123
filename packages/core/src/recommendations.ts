/**
 * Rules + affinity personalization for lifecycle EDM (Welcome / Win-back).
 * No ML ranking — deterministic collection picks from purchase/browse/tag signals.
 */

export type RecommendationProduct = {
  title: string;
  handle: string;
  url: string;
  image: string;
  priceLabel: string;
};

export type RecommendedCollection = {
  handle: string;
  title: string;
  why: string;
  url: string;
  products: RecommendationProduct[];
};

export type PurchasedSignalItem = {
  title?: string;
  sku?: string | null;
  handle?: string | null;
  product_url?: string | null;
  product_id?: string | null;
};

export type PersonalizationSignals = {
  /** Product handles from last order / order history */
  purchasedHandles: string[];
  /** SKUs from last order */
  purchasedSkus: string[];
  /** Recent browse product handles when available */
  browsedHandles: string[];
  /** Subscriber tags (raw strings) */
  tags: string[];
  /** Optional segment / goal labels */
  goals: string[];
};

export type CatalogCollection = RecommendedCollection;

const GOAL_COLLECTION_HANDLES = [
  "metabolic-health",
  "performance-muscle",
  "longevity-wellness",
  "mens-vitality",
] as const;

/** Default Welcome merchandising when no browse/tag/segment signal exists. */
export const WELCOME_DEFAULT_HANDLES = [
  "best-sellers",
  "metabolic-health",
  "performance-muscle",
] as const;

/** Fallback Win-back merchandising when no last-order affinity can be resolved. */
export const WINBACK_DEFAULT_HANDLES = [
  "best-sellers",
  "longevity-wellness",
] as const;

export const COLLECTION_WHY: Record<string, string> = {
  "best-sellers":
    "Formulas customers reorder — clear labels, trusted actives, no guesswork.",
  "metabolic-health":
    "Everyday metabolic support with transparent dosing and premium sourcing.",
  "performance-muscle":
    "Training-day staples built for consistent routines and clear benefits.",
  "longevity-wellness":
    "Long-game wellness formulas for focus, recovery, and daily resilience.",
  "mens-vitality":
    "Targeted men’s vitality formulas with science-led ingredients and clear labels.",
};

/**
 * Static product→goal-collection affinity for AML catalogs.
 * `best-sellers` is intentionally omitted from affinity targets so win-back
 * prefers a related goal collection; best-sellers fills only as fallback.
 */
export const PRODUCT_GOAL_AFFINITY: Record<string, string> = {
  tongkat: "mens-vitality",
  "horn-goat-weed": "mens-vitality",
  fadogiaagrestis: "mens-vitality",
  shilajit: "mens-vitality",
  "prostate-guard": "mens-vitality",
  creatine: "performance-muscle",
  turkesterone: "performance-muscle",
  ecdysterone: "performance-muscle",
  berberine: "metabolic-health",
  inositol: "metabolic-health",
  "red-yeast-rice": "metabolic-health",
  nac: "longevity-wellness",
  nmn: "longevity-wellness",
  tmg: "longevity-wellness",
  glutathione: "longevity-wellness",
  magnesium: "longevity-wellness",
  ashwagandha: "longevity-wellness",
  saffron: "longevity-wellness",
};

const TAG_GOAL_RULES: Array<{ pattern: RegExp; handle: string }> = [
  {
    pattern: /metabolic|berberine|inositol|glucose|cholesterol/i,
    handle: "metabolic-health",
  },
  {
    pattern:
      /performance|muscle|creatine|turkesterone|ecdysterone|train|strength/i,
    handle: "performance-muscle",
  },
  {
    pattern: /longevity|sleep|magnesium|nmn|nac|recovery|focus|energy/i,
    handle: "longevity-wellness",
  },
  {
    pattern: /vitality|tongkat|fadogia|shilajit|testosterone|hormone/i,
    handle: "mens-vitality",
  },
  {
    // NZ popup “Women’s Wellness” — no women-only collection; map to metabolic.
    pattern: /women'?s?\s*wellness|womens?-wellness/i,
    handle: "metabolic-health",
  },
];

/**
 * AlphaMens Lab NZ popup goal options → collection handles.
 * Labels match the live Klaviyo popup the Ermes form replaces.
 */
export const AML_NZ_POPUP_GOALS = [
  {
    label: "Energy & Longevity",
    value: "longevity-wellness",
    handle: "longevity-wellness",
  },
  {
    label: "Strength & Performance",
    value: "performance-muscle",
    handle: "performance-muscle",
  },
  {
    label: "Men’s Vitality",
    value: "mens-vitality",
    handle: "mens-vitality",
  },
  {
    label: "Women’s Wellness",
    value: "womens-wellness",
    handle: "metabolic-health",
  },
] as const;

export type AmlNzPopupGoal = (typeof AML_NZ_POPUP_GOALS)[number];

/** Normalize a popup select value or free-text label into a goal handle + label. */
export function normalizePopupGoal(
  raw: string | null | undefined,
): { handle: string; label: string; value: string } | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const lowered = trimmed.toLowerCase().replace(/['’]/g, "");
  for (const goal of AML_NZ_POPUP_GOALS) {
    const labelKey = goal.label.toLowerCase().replace(/['’]/g, "");
    if (
      lowered === goal.value.toLowerCase() ||
      lowered === goal.handle.toLowerCase() ||
      lowered === labelKey ||
      lowered.replace(/\s+/g, "-") === labelKey.replace(/\s+/g, "-") ||
      lowered.replace(/\s+/g, " & ") === labelKey
    ) {
      return {
        handle: goal.handle,
        label: goal.label,
        value: goal.value,
      };
    }
  }
  // Fall back to tag rules so readable free text still personalizes Welcome.
  for (const rule of TAG_GOAL_RULES) {
    if (rule.pattern.test(trimmed)) {
      return { handle: rule.handle, label: trimmed, value: trimmed };
    }
  }
  return null;
}

export function productHandleFromUrl(
  url: string | null | undefined,
): string | null {
  if (!url) return null;
  const match = String(url).match(/\/products\/([a-z0-9-]+)/i);
  return match?.[1]?.toLowerCase() ?? null;
}

export function normalizeHandle(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const cleaned = String(value)
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "");
  return cleaned || null;
}

export function collectPurchasedHandles(
  items: PurchasedSignalItem[],
): string[] {
  const handles = new Set<string>();
  for (const item of items) {
    const fromField = normalizeHandle(item.handle ?? null);
    const fromUrl = productHandleFromUrl(item.product_url ?? null);
    if (fromField) handles.add(fromField);
    if (fromUrl) handles.add(fromUrl);
  }
  return [...handles];
}

export function collectPurchasedSkus(items: PurchasedSignalItem[]): string[] {
  return [
    ...new Set(
      items
        .map((item) =>
          typeof item.sku === "string" ? item.sku.trim().toUpperCase() : "",
        )
        .filter(Boolean),
    ),
  ];
}

export function signalsFromTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag) => String(tag ?? "").trim())
    .filter((tag) => tag.length > 0);
}

/** Map readable tags/goals to collection handles. Opaque klaviyo:* tags yield nothing. */
export function goalHandlesFromSignals(
  signals: PersonalizationSignals,
): string[] {
  const scored = new Map<string, number>();
  const bump = (handle: string, weight: number) => {
    scored.set(handle, (scored.get(handle) ?? 0) + weight);
  };

  for (const handle of signals.browsedHandles) {
    const goal = PRODUCT_GOAL_AFFINITY[handle];
    if (goal) bump(goal, 3);
  }
  for (const goal of signals.goals) {
    const normalized = normalizeHandle(goal);
    if (normalized && GOAL_COLLECTION_HANDLES.includes(normalized as never)) {
      bump(normalized, 4);
    }
    for (const rule of TAG_GOAL_RULES) {
      if (rule.pattern.test(goal)) bump(rule.handle, 3);
    }
  }
  for (const tag of signals.tags) {
    if (/^klaviyo:/i.test(tag)) continue;
    for (const rule of TAG_GOAL_RULES) {
      if (rule.pattern.test(tag)) bump(rule.handle, 2);
    }
  }

  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([handle]) => handle);
}

export function affinityHandlesFromPurchases(
  purchasedHandles: string[],
): string[] {
  const scored = new Map<string, number>();
  for (const handle of purchasedHandles) {
    const goal = PRODUCT_GOAL_AFFINITY[handle];
    if (!goal) continue;
    scored.set(goal, (scored.get(goal) ?? 0) + 1);
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([handle]) => handle);
}

export function excludePurchasedFromCollections(
  collections: CatalogCollection[],
  purchasedHandles: string[],
  purchasedSkus: string[] = [],
): CatalogCollection[] {
  const handleSet = new Set(purchasedHandles.map((h) => h.toLowerCase()));
  const skuSet = new Set(purchasedSkus.map((s) => s.toUpperCase()));
  return collections
    .map((collection) => ({
      ...collection,
      products: collection.products.filter((product) => {
        if (handleSet.has(product.handle.toLowerCase())) return false;
        // SKU is optional on storefront products; skip only when present on product url/title is not enough
        if (
          skuSet.size > 0 &&
          skuSet.has(product.handle.toUpperCase()) // rare; keep handle-primary exclusion
        ) {
          return false;
        }
        return true;
      }),
    }))
    .filter((collection) => collection.products.length > 0);
}

function pickFromCatalog(
  catalog: CatalogCollection[],
  handles: string[],
  limit: number,
): CatalogCollection[] {
  const byHandle = new Map(catalog.map((c) => [c.handle, c]));
  const out: CatalogCollection[] = [];
  const seen = new Set<string>();
  for (const handle of handles) {
    if (seen.has(handle)) continue;
    const found = byHandle.get(handle);
    if (!found) continue;
    out.push(found);
    seen.add(handle);
    if (out.length >= limit) break;
  }
  return out;
}

function fillWithDefaults(
  picked: CatalogCollection[],
  catalog: CatalogCollection[],
  defaults: readonly string[],
  limit: number,
): CatalogCollection[] {
  if (picked.length >= limit) return picked.slice(0, limit);
  const seen = new Set(picked.map((c) => c.handle));
  const filled = [...picked];
  for (const handle of defaults) {
    if (filled.length >= limit) break;
    if (seen.has(handle)) continue;
    const found = catalog.find((c) => c.handle === handle);
    if (!found) continue;
    filled.push(found);
    seen.add(handle);
  }
  // Last resort: any remaining catalog collections
  for (const collection of catalog) {
    if (filled.length >= limit) break;
    if (seen.has(collection.handle)) continue;
    filled.push(collection);
    seen.add(collection.handle);
  }
  return filled;
}

export function recommendWelcomeCollections(
  catalog: CatalogCollection[],
  signals: PersonalizationSignals,
  limit = 3,
): CatalogCollection[] {
  const fromSignals = goalHandlesFromSignals(signals);
  const picked = pickFromCatalog(catalog, fromSignals, limit);
  return fillWithDefaults(picked, catalog, WELCOME_DEFAULT_HANDLES, limit);
}

export function recommendWinbackCollections(
  catalog: CatalogCollection[],
  signals: PersonalizationSignals,
  limit = 2,
): CatalogCollection[] {
  const affinity = affinityHandlesFromPurchases(signals.purchasedHandles);
  // Prefer related goal collections; append best-sellers as soft fill
  const preferred = [...affinity, "best-sellers", ...WINBACK_DEFAULT_HANDLES];
  const picked = pickFromCatalog(catalog, preferred, limit);
  const filled = fillWithDefaults(
    picked,
    catalog,
    WINBACK_DEFAULT_HANDLES,
    limit,
  );
  return excludePurchasedFromCollections(
    filled,
    signals.purchasedHandles,
    signals.purchasedSkus,
  );
}

export type PersonalizationMode = "welcome" | "winback";

export function recommendCollectionsForMode(
  mode: PersonalizationMode,
  catalog: CatalogCollection[],
  signals: PersonalizationSignals,
): CatalogCollection[] {
  if (mode === "welcome") {
    return recommendWelcomeCollections(catalog, signals);
  }
  return recommendWinbackCollections(catalog, signals);
}

export function emptySignals(): PersonalizationSignals {
  return {
    purchasedHandles: [],
    purchasedSkus: [],
    browsedHandles: [],
    tags: [],
    goals: [],
  };
}
