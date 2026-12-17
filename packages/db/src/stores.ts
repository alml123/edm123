import { randomUUID } from "node:crypto";
import { seal, unseal } from "@ermes/core/secret-box";
import {
  EmailDeliveryDisabledError,
  type MerchantSettings,
} from "@ermes/core/installation";
import {
  storeCreateSchema,
  storeCredentialKeys,
  storeIntegrationSchema,
  storeMerchantSchema,
  type StoreCredentialKey,
  type StoreStatus,
  type StoreSyncStatus,
} from "@ermes/core/stores";
import { getPool } from "./client.js";

type StoreRow = {
  id: string;
  name: string;
  shop_domain: string | null;
  merchant: MerchantSettings | null;
  brand_kit?: unknown;
  credentials: Record<string, string>;
  delivery_enabled: boolean;
  shopify_verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const credentialPresence = (credentials: Record<string, string>) =>
  Object.fromEntries(
    storeCredentialKeys.map((key) => [key, Boolean(credentials[key])]),
  ) as Record<StoreCredentialKey, boolean>;

async function syncStatusForShop(
  shopDomain: string | null,
): Promise<{ active: boolean; sync: StoreSyncStatus | null }> {
  if (!shopDomain) return { active: false, sync: null };
  const state = (
    await getPool().query(
      "SELECT * FROM shopify_connector WHERE shop_domain=$1",
      [shopDomain],
    )
  ).rows[0];
  if (!state) return { active: false, sync: null };
  const counts = (
    await getPool().query(
      "SELECT kind,count(*)::int AS count FROM shopify_object WHERE shop_domain=$1 GROUP BY kind",
      [shopDomain],
    )
  ).rows;
  const jobs = (
    await getPool().query(
      "SELECT count(*) FILTER(WHERE state='pending')::int AS pending,count(*) FILTER(WHERE state='pending' AND attempts>0)::int AS failed FROM shopify_webhook WHERE shop_domain=$1",
      [shopDomain],
    )
  ).rows[0];
  const commands = (
    await getPool().query(
      "SELECT count(*)::int AS failed FROM shopify_command WHERE shop_domain=$1 AND state='pending' AND attempts>0",
      [shopDomain],
    )
  ).rows[0];
  return {
    active: Boolean(state.enabled),
    sync: {
      counts: Object.fromEntries(counts.map((r) => [r.kind, r.count])),
      completed: ["customers", "products", "orders"].filter(
        (k) => state.cursors[k]?.completedAt,
      ),
      pendingWebhooks: jobs.pending,
      failedJobs: jobs.failed + commands.failed,
      lastWebhookAt: state.last_webhook_at?.toISOString() ?? null,
      lastSyncAt: state.last_sync_at?.toISOString() ?? null,
      lastRecoveryAt: state.last_recovery_at?.toISOString() ?? null,
      error: state.last_error,
    },
  };
}

function toStatus(
  row: StoreRow,
  connector: { active: boolean; sync: StoreSyncStatus | null },
): StoreStatus {
  return {
    id: row.id,
    name: row.name,
    shopDomain: row.shop_domain,
    merchant: row.merchant,
    credentials: credentialPresence(row.credentials ?? {}),
    deliveryEnabled: row.delivery_enabled,
    shopifyVerifiedAt: row.shopify_verified_at?.toISOString() ?? null,
    shopifyConnectorActive: connector.active,
    shopifySync: connector.sync,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function storeRow(id: string): Promise<StoreRow> {
  const { rows } = await getPool().query(
    "SELECT * FROM ermes_store WHERE id=$1",
    [id],
  );
  if (!rows[0]) throw new Error("Store not found");
  return rows[0] as StoreRow;
}

export async function primaryStoreId(): Promise<string> {
  const { rows } = await getPool().query(
    "SELECT id FROM ermes_store ORDER BY created_at ASC, id ASC LIMIT 1",
  );
  if (!rows[0]?.id) {
    throw new Error("Create a store before managing messaging data");
  }
  return String(rows[0].id);
}

export async function requireStoreId(storeId: string): Promise<string> {
  const id = storeId.trim();
  if (!id) throw new StoreScopeError("store_id is required");
  const { rows } = await getPool().query(
    "SELECT id FROM ermes_store WHERE id=$1",
    [id],
  );
  if (!rows[0]) throw new StoreScopeError(`Unknown store ${id}`);
  return id;
}

/** Raised whenever a record's store cannot be determined or two signals disagree. */
export class StoreScopeError extends Error {
  constructor(message: string) {
    super(`${message} (hard store isolation)`);
    this.name = "StoreScopeError";
  }
}

/**
 * Resolve the one store a record belongs to. Hard isolation: never falls back
 * to the primary store unless a caller opts in explicitly, and a store_id that
 * disagrees with the shop domain is rejected instead of silently preferred.
 */
export async function resolveStoreId(input?: {
  storeId?: string | null;
  shopDomain?: string | null;
  fallbackToPrimary?: boolean;
}): Promise<string> {
  const explicit = input?.storeId?.trim()
    ? await requireStoreId(input.storeId)
    : undefined;
  const shopDomain = input?.shopDomain?.trim();
  if (shopDomain) {
    const store = await storeRowByShopDomain(shopDomain);
    if (!store && !explicit) {
      throw new StoreScopeError(`Unknown shop domain ${shopDomain}`);
    }
    if (store && explicit && store.id !== explicit) {
      throw new StoreScopeError(
        `store_id ${explicit} does not match shop ${shopDomain} (${store.id})`,
      );
    }
    if (store) return store.id;
  }
  if (explicit) return explicit;
  if (input?.fallbackToPrimary === true) return primaryStoreId();
  throw new StoreScopeError("Could not resolve store_id");
}

/** Every store/shop signal an event-like record may carry. */
export function storeSignals(...sources: unknown[]): {
  storeIds: string[];
  shopDomains: string[];
} {
  const storeIds = new Set<string>();
  const shopDomains = new Set<string>();
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    const record = source as Record<string, unknown>;
    for (const key of ["store_id", "storeId"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) storeIds.add(value.trim());
    }
    for (const key of ["shop_domain", "shopify_shop", "shop", "shopDomain"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim())
        shopDomains.add(value.trim().toLowerCase());
    }
  }
  return { storeIds: [...storeIds], shopDomains: [...shopDomains] };
}

/**
 * Strict resolver for events, webhooks and flow triggers: every store_id and
 * shop domain found must point at the same single store, otherwise the record
 * is rejected. Never falls back to a default store.
 */
export async function resolveStrictStoreId(
  ...sources: unknown[]
): Promise<string> {
  const { storeIds, shopDomains } = storeSignals(...sources);
  if (storeIds.length === 0 && shopDomains.length === 0) {
    throw new StoreScopeError("No store_id or shop domain on record");
  }
  const resolved = new Set<string>();
  for (const id of storeIds) resolved.add(await requireStoreId(id));
  for (const domain of shopDomains) {
    const store = await storeRowByShopDomain(domain);
    if (!store) throw new StoreScopeError(`Unknown shop domain ${domain}`);
    resolved.add(store.id);
  }
  if (resolved.size !== 1) {
    throw new StoreScopeError(
      `Conflicting store signals: ${[...resolved].join(", ")}`,
    );
  }
  return [...resolved][0]!;
}

export async function storeRowByShopDomain(
  shopDomain: string,
): Promise<StoreRow | undefined> {
  const { rows } = await getPool().query(
    "SELECT * FROM ermes_store WHERE shop_domain=$1",
    [shopDomain.toLowerCase()],
  );
  return rows[0] as StoreRow | undefined;
}

/** Keep legacy singleton fields aligned with the primary (first) store for old callers. */
export async function mirrorPrimaryStoreToInstallation() {
  const { rows } = await getPool().query(
    "SELECT * FROM ermes_store ORDER BY created_at ASC, id ASC LIMIT 1",
  );
  const primary = rows[0] as StoreRow | undefined;
  if (!primary) return;
  await getPool().query(
    `UPDATE ermes_installation SET
      merchant=$1,
      credentials=$2,
      shop_domain=$3,
      shopify_verified_at=$4,
      delivery_enabled=$5,
      updated_at=now()
    WHERE id=1`,
    [
      primary.merchant,
      JSON.stringify(primary.credentials ?? {}),
      primary.shop_domain,
      primary.shopify_verified_at,
      primary.delivery_enabled,
    ],
  );
}

export async function listStores(): Promise<StoreStatus[]> {
  const { rows } = await getPool().query(
    "SELECT * FROM ermes_store ORDER BY created_at ASC, id ASC",
  );
  const result: StoreStatus[] = [];
  for (const row of rows as StoreRow[]) {
    result.push(toStatus(row, await syncStatusForShop(row.shop_domain)));
  }
  return result;
}

export async function getStore(id: string): Promise<StoreStatus> {
  const row = await storeRow(id);
  return toStatus(row, await syncStatusForShop(row.shop_domain));
}

export async function createStore(input: unknown): Promise<StoreStatus> {
  const parsed = storeCreateSchema.parse(input);
  if (parsed.shopDomain) {
    const existing = await storeRowByShopDomain(parsed.shopDomain);
    if (existing)
      throw new Error("A store with this Shopify domain already exists");
  }
  const id = `store_${randomUUID().replace(/-/g, "")}`;
  await getPool().query(
    `INSERT INTO ermes_store(id,name,shop_domain) VALUES($1,$2,$3)`,
    [id, parsed.name, parsed.shopDomain ?? null],
  );
  await mirrorPrimaryStoreToInstallation();
  return getStore(id);
}

export async function saveStoreMerchant(
  id: string,
  input: unknown,
): Promise<StoreStatus> {
  const merchant = storeMerchantSchema.parse(input);
  const row = await storeRow(id);
  await getPool().query(
    `UPDATE ermes_store SET merchant=$2, name=COALESCE(NULLIF($3,''), name), updated_at=now() WHERE id=$1`,
    [id, merchant, merchant.storeName],
  );
  const primary = (
    await getPool().query(
      "SELECT id FROM ermes_store ORDER BY created_at ASC, id ASC LIMIT 1",
    )
  ).rows[0];
  if (primary?.id === row.id) {
    await getPool().query(
      "UPDATE ermes_installation SET merchant=$1, updated_at=now() WHERE id=1",
      [merchant],
    );
  }
  return getStore(id);
}

export async function saveStoreIntegrations(
  id: string,
  input: unknown,
): Promise<StoreStatus> {
  const parsed = storeIntegrationSchema.parse(input);
  const row = await storeRow(id);
  if (
    parsed.shopDomain &&
    row.shop_domain &&
    parsed.shopDomain !== row.shop_domain
  ) {
    const conflict = await storeRowByShopDomain(parsed.shopDomain);
    if (conflict && conflict.id !== id)
      throw new Error("Another store already uses this Shopify domain");
  }
  const credentials: Record<string, string> = {};
  for (const key of storeCredentialKeys)
    if (parsed[key]) credentials[key] = seal(parsed[key], key);
  await getPool().query(
    `UPDATE ermes_store SET
      credentials=credentials || $2::jsonb,
      shop_domain=COALESCE($3, shop_domain),
      shopify_verified_at=CASE WHEN $4 THEN NULL ELSE shopify_verified_at END,
      updated_at=now()
    WHERE id=$1`,
    [
      id,
      JSON.stringify(credentials),
      parsed.shopDomain ?? null,
      Object.keys(parsed).some((key) => key.startsWith("shop")),
    ],
  );
  await mirrorPrimaryStoreToInstallation();
  return getStore(id);
}

/**
 * Rename the store's workspace label (store picker, overview) without touching
 * merchant.storeName, which is what emails show as {{store_name}}.
 */
export async function renameStore(
  id: string,
  input: unknown,
): Promise<StoreStatus> {
  const name = typeof input === "string" ? input.trim() : "";
  if (!name || name.length > 120)
    throw new Error("Store name must be 1-120 characters");
  await storeRow(id);
  await getPool().query(
    "UPDATE ermes_store SET name=$2, updated_at=now() WHERE id=$1",
    [id, name],
  );
  return getStore(id);
}

export async function setStoreDeliveryEnabled(
  id: string,
  enabled: boolean,
  confirmedSender = false,
): Promise<StoreStatus> {
  const row = await storeRow(id);
  if (enabled) {
    if (!row.merchant?.senderEmail)
      throw new Error("Save the store sender before enabling delivery");
    if (!row.credentials.resendApiKey)
      throw new Error("Save the store Resend API key before enabling delivery");
    if (!confirmedSender)
      throw new Error("Confirm the sender domain is verified in Resend");
  }
  await getPool().query(
    "UPDATE ermes_store SET delivery_enabled=$2, updated_at=now() WHERE id=$1",
    [id, enabled],
  );
  await mirrorPrimaryStoreToInstallation();
  return getStore(id);
}

export async function getStoreCredential(
  id: string,
  key: StoreCredentialKey,
): Promise<string | undefined> {
  const row = await storeRow(id);
  return row.credentials[key] ? unseal(row.credentials[key], key) : undefined;
}

/** Distinct Resend webhook signing secrets across every store (for multi-account ingress). */
export async function listResendWebhookSecrets(): Promise<string[]> {
  const { rows } = await getPool().query(
    `SELECT DISTINCT credentials->>'resendWebhookSecret' AS sealed
     FROM ermes_store
     WHERE credentials ? 'resendWebhookSecret'`,
  );
  const secrets: string[] = [];
  for (const row of rows) {
    if (!row.sealed) continue;
    try {
      secrets.push(unseal(String(row.sealed), "resendWebhookSecret"));
    } catch {
      // Skip undecryptable rows rather than rejecting the whole webhook.
    }
  }
  return secrets;
}

export async function getStoreCredentialByShop(
  shopDomain: string,
  key: StoreCredentialKey,
): Promise<string | undefined> {
  const row = await storeRowByShopDomain(shopDomain);
  if (!row) return undefined;
  return row.credentials[key] ? unseal(row.credentials[key], key) : undefined;
}

export async function storeDeliveryCredentials(id: string) {
  const row = await storeRow(id);
  if (!row.delivery_enabled) throw new EmailDeliveryDisabledError();
  const apiKey = row.credentials.resendApiKey
    ? unseal(row.credentials.resendApiKey, "resendApiKey")
    : undefined;
  if (!apiKey || !row.merchant?.senderEmail)
    throw new Error(
      "Configure the store email provider and sender before enabling delivery",
    );
  return {
    apiKey,
    senderEmail: row.merchant.senderEmail as string,
    senderName: row.merchant.senderName as string | undefined,
  };
}

export async function markStoreShopifyVerified(
  id: string,
  shopDomain: string,
  credentials: { clientId: string; clientSecret: string },
) {
  const updated: Record<string, string> = {
    shopifyClientId: seal(credentials.clientId, "shopifyClientId"),
    shopifyClientSecret: seal(credentials.clientSecret, "shopifyClientSecret"),
  };
  await getPool().query(
    `UPDATE ermes_store SET
      credentials=credentials || $2::jsonb,
      shop_domain=$3,
      shopify_verified_at=now(),
      updated_at=now()
    WHERE id=$1`,
    [id, JSON.stringify(updated), shopDomain],
  );
  await mirrorPrimaryStoreToInstallation();
}

/**
 * Origin used in a store's emails for open/click tracking and unsubscribe
 * links: the store's branded tracking domain when set, otherwise APP_URL.
 */
export async function storeLinkBaseUrl(
  storeId: string,
): Promise<string | null> {
  const fallback = process.env.APP_URL?.replace(/\/$/, "") || null;
  try {
    const row = await storeRow(storeId);
    const configured = (row.merchant as { trackingBaseUrl?: string } | null)
      ?.trackingBaseUrl;
    if (configured) {
      const url = new URL(configured);
      if (url.protocol === "https:") return url.origin;
    }
  } catch {
    // Unknown store or malformed value: keep the app origin.
  }
  return fallback;
}

/** Hosts of every store's branded tracking domain. */
export async function listStoreTrackingHosts(): Promise<string[]> {
  const { rows } = await getPool().query(
    "SELECT merchant->>'trackingBaseUrl' AS url FROM ermes_store WHERE merchant ? 'trackingBaseUrl'",
  );
  const hosts = new Set<string>();
  for (const row of rows as { url: string | null }[]) {
    if (!row.url) continue;
    try {
      hosts.add(new URL(row.url).host.toLowerCase());
    } catch {
      // ignore malformed entries
    }
  }
  return [...hosts];
}
