import { createHash } from "node:crypto";
import { unseal } from "@ermes/core/secret-box";
import {
  installationRow,
  storeRow,
  storeRowByShopDomain,
} from "@ermes/db";

export type Json = Record<string, any>;
export interface ShopifyCredentials {
  shop: string;
  clientId: string;
  clientSecret: string;
}
export const API_VERSION = "2026-07";
export const READ_SCOPES = ["read_orders", "read_customers", "read_products"];
const tokenCache = new Map<string, { value: string; expiresAt: number }>();

function readSealed(
  credentials: Record<string, string>,
  key: string,
): string {
  return credentials[key] ? unseal(credentials[key], key) : "";
}

export async function loadShopifyCredentials(
  shopDomain?: string,
): Promise<ShopifyCredentials> {
  if (shopDomain) {
    const store = await storeRowByShopDomain(shopDomain);
    if (store) {
      return {
        shop: store.shop_domain ?? shopDomain,
        clientId: readSealed(store.credentials, "shopifyClientId"),
        clientSecret: readSealed(store.credentials, "shopifyClientSecret"),
      };
    }
  }
  const row = await installationRow();
  return {
    shop: shopDomain ?? row.shop_domain ?? "",
    clientId: readSealed(row.credentials, "shopifyClientId"),
    clientSecret: readSealed(row.credentials, "shopifyClientSecret"),
  };
}

export async function loadShopifyCredentialsForStore(
  storeId: string,
): Promise<ShopifyCredentials> {
  const store = await storeRow(storeId);
  return {
    shop: store.shop_domain ?? "",
    clientId: readSealed(store.credentials, "shopifyClientId"),
    clientSecret: readSealed(store.credentials, "shopifyClientSecret"),
  };
}

export class ShopifyClient {
  constructor(
    readonly credentials: ShopifyCredentials,
    private readonly request: typeof fetch = fetch,
  ) {
    if (
      !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(credentials.shop) ||
      !credentials.clientId ||
      !credentials.clientSecret
    )
      throw new Error(
        "Save your Shopify domain, app client ID and client secret first",
      );
  }
  private get cacheKey() {
    return createHash("sha256")
      .update(JSON.stringify(this.credentials))
      .digest("hex");
  }
  async accessToken() {
    const cached = tokenCache.get(this.cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
    const response = await this.request(
      `https://${this.credentials.shop}/admin/oauth/access_token`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: this.credentials.clientId,
          client_secret: this.credentials.clientSecret,
        }),
      },
    );
    if (!response.ok)
      throw new Error(
        `Shopify authentication failed (${response.status}). Check the app installation and credentials.`,
      );
    const data = (await response.json()) as Json;
    if (typeof data.access_token !== "string" || !data.access_token)
      throw new Error("Shopify returned no access token");
    // Never persist or return this token to the browser; a rotated secret changes the cache key.
    if (tokenCache.size > 20) tokenCache.clear();
    tokenCache.set(this.cacheKey, {
      value: data.access_token,
      expiresAt:
        Date.now() + Math.min(Number(data.expires_in) || 86400, 86400) * 1000,
    });
    return data.access_token;
  }
  async graphql<T extends Json = Json>(
    query: string,
    variables: Json = {},
  ): Promise<T> {
    const response = await this.request(
      `https://${this.credentials.shop}/admin/api/${API_VERSION}/graphql.json`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
        headers: {
          "content-type": "application/json",
          "x-shopify-access-token": await this.accessToken(),
        },
        body: JSON.stringify({ query, variables }),
      },
    );
    if (response.status === 401) tokenCache.delete(this.cacheKey);
    if (!response.ok)
      throw new Error(
        `Shopify API request failed (${response.status}); the worker will retry.`,
      );
    const payload = (await response.json()) as Json;
    if (payload.errors?.length || !payload.data) {
      // Upstream messages can contain query arguments/customer data. Keep diagnostics bounded and generic.
      const codes = [
        ...new Set(
          (payload.errors ?? [])
            .map((e: Json) => e.extensions?.code)
            .filter(
              (v: unknown) => typeof v === "string" && /^[A-Z_]+$/.test(v),
            ),
        ),
      ];
      throw new Error(
        `Shopify could not complete the request${codes.length ? ` (${codes.join(", ")})` : ""}. Check app scopes and protected customer data access.`,
      );
    }
    return payload.data as T;
  }
  async profile() {
    const data = await this.graphql(`query ErmesStoreProfile {
      shop { id name myshopifyDomain primaryDomain { url } ianaTimezone contactEmail }
      currentAppInstallation { accessScopes { handle } }
    }`);
    if (!data.shop || data.shop.myshopifyDomain !== this.credentials.shop)
      throw new Error("Shopify returned an unexpected store");
    const scopes = (data.currentAppInstallation?.accessScopes ?? []).map(
      (s: Json) => String(s.handle),
    );
    return { shop: data.shop, scopes: scopes as string[] };
  }
}
export async function shopifyClient(shopDomain?: string) {
  return new ShopifyClient(await loadShopifyCredentials(shopDomain));
}
export async function shopifyClientForStore(storeId: string) {
  return new ShopifyClient(await loadShopifyCredentialsForStore(storeId));
}
