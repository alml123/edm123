import {
  brandKitSchema,
  normalizeBrandKit,
  type BrandKit,
} from "@ermes/core/brand-kit";

import { getPool } from "./client.js";

/** The store's brand kit, with neutral defaults for anything unset. */
export async function getStoreBrandKit(storeId: string): Promise<BrandKit> {
  const { rows } = await getPool().query<{ brand_kit: unknown }>(
    "SELECT brand_kit FROM ermes_store WHERE id=$1",
    [storeId],
  );
  if (!rows[0]) throw new Error("Store not found");
  return normalizeBrandKit(rows[0].brand_kit);
}

/** Replace one store's brand kit. Touches no other store and no template. */
export async function saveStoreBrandKit(
  storeId: string,
  input: unknown,
): Promise<BrandKit> {
  const kit = brandKitSchema.parse(input);
  const { rowCount } = await getPool().query(
    "UPDATE ermes_store SET brand_kit=$2, updated_at=now() WHERE id=$1",
    [storeId, JSON.stringify(kit)],
  );
  if (!rowCount) throw new Error("Store not found");
  return kit;
}

/** The saved brand kit, or null when the store never saved one. */
export async function readSavedStoreBrandKit(
  storeId: string,
): Promise<BrandKit | null> {
  const { rows } = await getPool().query<{ brand_kit: unknown }>(
    "SELECT brand_kit FROM ermes_store WHERE id=$1",
    [storeId],
  );
  return rows[0]?.brand_kit ? normalizeBrandKit(rows[0].brand_kit) : null;
}
