"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { adminFetch } from "./admin-api";

export type WorkspaceStore = {
  id: string;
  name: string;
  shopDomain: string | null;
  deliveryEnabled: boolean;
  shopifyConnectorActive: boolean;
};

type StoreScopeValue = {
  ready: boolean;
  stores: WorkspaceStore[];
  storeId: string | null;
  store: WorkspaceStore | null;
  setStoreId: (id: string) => void;
  refreshStores: () => Promise<void>;
};

const STORAGE_KEY = "ermes.activeStoreId";
const StoreScopeContext = createContext<StoreScopeValue | null>(null);

function readStoredStoreId() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function StoreScopeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [storeId, setStoreIdState] = useState<string | null>(null);
  const storesQuery = useQuery({
    queryKey: ["messaging", "stores"],
    queryFn: () =>
      adminFetch<{ stores: WorkspaceStore[] }>("stores").then(
        (data) => data.stores ?? [],
      ),
  });

  const stores = storesQuery.data ?? [];

  useEffect(() => {
    if (!stores.length) {
      setStoreIdState(null);
      return;
    }
    const preferred = readStoredStoreId();
    const next =
      (preferred && stores.some((store) => store.id === preferred)
        ? preferred
        : null) ?? stores[0].id;
    setStoreIdState((current) => current ?? next);
  }, [stores]);

  const setStoreId = useCallback(
    (id: string) => {
      setStoreIdState(id);
      try {
        window.localStorage.setItem(STORAGE_KEY, id);
      } catch {
        // Ignore quota / private-mode failures.
      }
      void queryClient.invalidateQueries({ queryKey: ["messaging"] });
    },
    [queryClient],
  );

  const refreshStores = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["messaging", "stores"] });
  }, [queryClient]);

  const value = useMemo<StoreScopeValue>(
    () => ({
      ready: !storesQuery.isLoading,
      stores,
      storeId,
      store: stores.find((row) => row.id === storeId) ?? null,
      setStoreId,
      refreshStores,
    }),
    [refreshStores, setStoreId, storeId, stores, storesQuery.isLoading],
  );

  return (
    <StoreScopeContext.Provider value={value}>
      {children}
    </StoreScopeContext.Provider>
  );
}

export function useStoreScope() {
  const value = useContext(StoreScopeContext);
  if (!value) {
    throw new Error("useStoreScope must be used within StoreScopeProvider");
  }
  return value;
}

export function useOptionalStoreScope() {
  return useContext(StoreScopeContext);
}
