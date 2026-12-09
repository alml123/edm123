import { z } from "zod";

/**
 * Per-store brand kit. Stored on ermes_store.brand_kit, one per store, never
 * shared. It is only ever exposed as NEW render-time merge variables
 * (brand_*); existing templates and flows are never rewritten.
 */
const hex = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour such as #1F3D2B");

const httpsUrl = z.union([
  z.literal(""),
  z
    .string()
    .trim()
    .url()
    .max(500)
    .refine((value) => new URL(value).protocol === "https:", "Use https://"),
]);

export const BRAND_FONT_STACKS = {
  "helvetica-neue": "'Helvetica Neue', Helvetica, Arial, sans-serif",
  raleway: "Raleway, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  inter: "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  georgia: "Georgia, 'Times New Roman', serif",
  garamond: "'EB Garamond', Garamond, Georgia, serif",
  "playfair-display": "'Playfair Display', Georgia, serif",
  "cormorant-garamond": "'Cormorant Garamond', Garamond, Georgia, serif",
  futura: "Futura, 'Trebuchet MS', Arial, sans-serif",
  "system-ui":
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
} as const;
export type BrandFontKey = keyof typeof BRAND_FONT_STACKS;
const fontKeys = Object.keys(BRAND_FONT_STACKS) as [
  BrandFontKey,
  ...BrandFontKey[],
];

export const brandKitSchema = z
  .object({
    primary_color: hex,
    accent_color: hex,
    background_color: hex,
    text_color: hex,
    heading_font: z.enum(fontKeys),
    body_font: z.enum(fontKeys),
    button_radius: z.number().int().min(0).max(32),
    tagline: z.string().trim().max(140),
    instagram_url: httpsUrl,
    facebook_url: httpsUrl,
    tiktok_url: httpsUrl,
    // Light/cream logo for dark backgrounds (public pages, dark email blocks).
    // The store's main email logo stays in store settings and is not replaced.
    logo_on_dark_url: httpsUrl,
  })
  .strict();
export type BrandKit = z.infer<typeof brandKitSchema>;

/** Neutral defaults: any template using brand_* still renders sensibly. */
export const DEFAULT_BRAND_KIT: BrandKit = {
  primary_color: "#111111",
  accent_color: "#8A7F72",
  background_color: "#FFFFFF",
  text_color: "#1A1A1A",
  heading_font: "helvetica-neue",
  body_font: "helvetica-neue",
  button_radius: 2,
  tagline: "",
  instagram_url: "",
  facebook_url: "",
  tiktok_url: "",
  logo_on_dark_url: "",
};

/** Lenient read: stored values that fail validation fall back field-by-field. */
export function normalizeBrandKit(value: unknown): BrandKit {
  const source =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const result = { ...DEFAULT_BRAND_KIT } as Record<string, unknown>;
  const shape = brandKitSchema.shape as Record<string, z.ZodTypeAny>;
  for (const key of Object.keys(DEFAULT_BRAND_KIT)) {
    const parsed = shape[key]!.safeParse(source[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return result as BrandKit;
}

export const BRAND_KIT_MERGE_TAGS = [
  "brand_primary_color",
  "brand_accent_color",
  "brand_background_color",
  "brand_text_color",
  "brand_heading_font",
  "brand_body_font",
  "brand_button_radius",
  "brand_tagline",
  "brand_instagram_url",
  "brand_facebook_url",
  "brand_tiktok_url",
  "brand_logo_on_dark_url",
] as const;

/** Merge variables added to every render for the store (additive only). */
export function brandKitTemplateContext(
  kit: BrandKit,
): Record<(typeof BRAND_KIT_MERGE_TAGS)[number], string> {
  return {
    brand_primary_color: kit.primary_color,
    brand_accent_color: kit.accent_color,
    brand_background_color: kit.background_color,
    brand_text_color: kit.text_color,
    brand_heading_font: BRAND_FONT_STACKS[kit.heading_font],
    brand_body_font: BRAND_FONT_STACKS[kit.body_font],
    brand_button_radius: `${kit.button_radius}px`,
    brand_tagline: kit.tagline,
    brand_instagram_url: kit.instagram_url,
    brand_facebook_url: kit.facebook_url,
    brand_tiktok_url: kit.tiktok_url,
    brand_logo_on_dark_url: kit.logo_on_dark_url,
  };
}
