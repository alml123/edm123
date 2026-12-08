import { getStore } from "@ermes/db";

export interface StoreBrand {
  logoUrl: string;
  name: string;
  url: string;
}

/** Public-page branding for one store; null when the store is unknown. */
export async function storeBrand(storeId?: string): Promise<StoreBrand | null> {
  if (!storeId) return null;
  try {
    const store = await getStore(storeId);
    const merchant = (store.merchant ?? null) as {
      logoUrl?: string;
      storeName?: string;
      storefrontUrl?: string;
    } | null;
    return {
      logoUrl: merchant?.logoUrl ?? "",
      name: merchant?.storeName || store.name || "",
      url:
        merchant?.storefrontUrl ||
        (store.shopDomain ? `https://${store.shopDomain}` : ""),
    };
  } catch {
    return null;
  }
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
