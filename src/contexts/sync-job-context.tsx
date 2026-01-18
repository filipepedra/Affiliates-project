"use client";

import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useSyncJob } from "@/hooks/use-sync-job";
import { AccessLevel } from "@prisma/client";

type SyncJobContextValue = ReturnType<typeof useSyncJob>;

const SyncJobContext = createContext<SyncJobContextValue | null>(null);

export function SyncJobProvider({ children }: { children: React.ReactNode }) {
  const syncJob = useSyncJob();
  const { user, isFetched } = useCurrentUser();
  const didBootstrapRef = useRef(false);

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
