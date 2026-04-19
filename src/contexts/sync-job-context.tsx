"use client";

import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useSyncJob } from "@/hooks/use-sync-job";
import { AccessLevel } from "@prisma/client";
import { useQueryClient } from "@tanstack/react-query";

type SyncJobContextValue = ReturnType<typeof useSyncJob>;

const SyncJobContext = createContext<SyncJobContextValue | null>(null);
const SYNC_INVALIDATION_ROOT_KEYS = new Set([
  "consents",
  "accounts",
  "transactions",
  "credit-cards",
  "credit-card-transactions",
  "home-financial-summary",
  "unified-transactions",
  "category-transactions",
  "eligible-unified-transactions",
  "group-eligible-add-item-expense-transactions",
]);

export function SyncJobProvider({ children }: { children: React.ReactNode }) {
  const syncJob = useSyncJob();
  const { jobId, status, completionMarker } = syncJob;
  const { user, isFetched } = useCurrentUser();
  const queryClient = useQueryClient();
  const didBootstrapRef = useRef(false);
  const fallbackExecutionKeyRef = useRef<string | null>(null);
  // Tracks the last successful execution invalidated to prevent duplicate
  // invalidations when status stays stable.
  const didInvalidateForExecutionRef = useRef<string | null>(null);

  useEffect(() => {
    if (didBootstrapRef.current) return;
    if (!isFetched || !user) return;
    if (!user.cpf) return;
    if (
      process.env.NODE_ENV === "development" &&
      user.accessLevel === AccessLevel.ADMIN
    ) {
      didBootstrapRef.current = true;
      return;
    }
    didBootstrapRef.current = true;
    void syncJob.bootstrap(true);
  }, [isFetched, syncJob, user]);

  useEffect(() => {
    if (status !== "SUCCESS" || !jobId) {
      fallbackExecutionKeyRef.current = null;
      return;
    }
    const executionKey =
      fallbackExecutionKeyRef.current ??
      (completionMarker
        ? `${jobId}:${completionMarker}`
        : (fallbackExecutionKeyRef.current = `${jobId}:missing:${
            globalThis.crypto?.randomUUID?.() ??
            `${Date.now()}-${Math.random()}`
          }`));
    if (didInvalidateForExecutionRef.current === executionKey) {
      return;
    }

    didInvalidateForExecutionRef.current = executionKey;
    void queryClient.invalidateQueries({
      predicate: query => {
        const rootKey = query.queryKey[0];
        return (
          typeof rootKey === "string" &&
          SYNC_INVALIDATION_ROOT_KEYS.has(rootKey)
        );
      },
    });
  }, [completionMarker, jobId, queryClient, status]);

  const value = useMemo(() => syncJob, [syncJob]);

  return (
    <SyncJobContext.Provider value={value}>{children}</SyncJobContext.Provider>
  );
}

export function useSyncJobContext() {
  const ctx = useContext(SyncJobContext);
  if (!ctx) {
    throw new Error("useSyncJobContext must be used within SyncJobProvider");
  }
  return ctx;
}
