import { z } from "zod";
import {
  integrationInputSchema,
  merchantSettingsSchema,
  type MerchantSettings,
} from "./installation.js";

export const storeCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    shopDomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/)
      .optional(),
  })
  .strict();
export type StoreCreateInput = z.infer<typeof storeCreateSchema>;

export const storeMerchantSchema = merchantSettingsSchema;
export type StoreMerchant = MerchantSettings;

export const storeIntegrationSchema = integrationInputSchema
  .omit({
    cloudinaryCloudName: true,
    cloudinaryApiKey: true,
    cloudinaryApiSecret: true,
  })
  .strict();
export type StoreIntegrationInput = z.infer<typeof storeIntegrationSchema>;

export const storeCredentialKeys = [
  "resendApiKey",
  "resendWebhookSecret",
  "shopifyClientId",
  "shopifyClientSecret",
] as const;
export type StoreCredentialKey = (typeof storeCredentialKeys)[number];

export interface StoreSyncStatus {
  counts: Record<string, number>;
  completed: string[];
  pendingWebhooks: number;
  failedJobs: number;
  lastWebhookAt: string | null;
  lastSyncAt: string | null;
  lastRecoveryAt: string | null;
  error: string | null;
}

export interface StoreStatus {
  id: string;
  name: string;
  shopDomain: string | null;
  merchant: MerchantSettings | null;
  credentials: Record<StoreCredentialKey, boolean>;
  deliveryEnabled: boolean;
  shopifyVerifiedAt: string | null;
  shopifyConnectorActive: boolean;
  shopifySync: StoreSyncStatus | null;
  createdAt: string;
  updatedAt: string;
}
