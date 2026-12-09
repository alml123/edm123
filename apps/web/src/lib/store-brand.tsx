import type { CSSProperties } from "react";
import { BRAND_FONT_STACKS } from "@ermes/core/brand-kit";
import { getStore, readSavedStoreBrandKit } from "@ermes/db";

export interface StoreBrand {
  logoUrl: string;
  name: string;
  url: string;
  /** CSS variables from the store's saved brand kit; undefined when unset. */
  style?: CSSProperties;
}

/** Public-page branding for one store; null when the store is unknown. */
export async function storeBrand(storeId?: string): Promise<StoreBrand | null> {
  if (!storeId) return null;
  try {
    const [store, kit] = await Promise.all([
      getStore(storeId),
      readSavedStoreBrandKit(storeId).catch(() => null),
    ]);
    const merchant = (store.merchant ?? null) as {
      logoUrl?: string;
      storeName?: string;
      storefrontUrl?: string;
    } | null;
    return {
      // Public pages use the brand kit's background; prefer its light logo.
      logoUrl: (kit?.logo_on_dark_url || merchant?.logoUrl) ?? "",
      name: merchant?.storeName || store.name || "",
      url:
        merchant?.storefrontUrl ||
        (store.shopDomain ? `https://${store.shopDomain}` : ""),
      style: kit
        ? ({
            "--brand-primary": kit.primary_color,
            "--brand-accent": kit.accent_color,
            "--brand-bg": kit.background_color,
            "--brand-text": kit.text_color,
            "--brand-heading-font": BRAND_FONT_STACKS[kit.heading_font],
            "--brand-body-font": BRAND_FONT_STACKS[kit.body_font],
            "--brand-radius": `${kit.button_radius}px`,
          } as CSSProperties)
        : undefined,
    };
  } catch {
    return null;
  }
}

/** Props for a public card: brand CSS variables + a hook for branded styles. */
export function brandCardProps(brand: StoreBrand | null) {
  return brand?.style ? { "data-branded": "true", style: brand.style } : {};
}

export function BrandHeader({ brand }: { brand: StoreBrand | null }) {
  if (!brand) return null;
  return brand.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={brand.name} className="unsubscribe-logo" src={brand.logoUrl} />
  ) : (
    <p className="eyebrow">{brand.name}</p>
  );
}
