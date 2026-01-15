"use client";

import type React from "react";
import { MainNav } from "@/components/main-nav";
import { Logo } from "@/components/logo";
import { PWAInstallPrompt } from "@/components/pwa-install-prompt";
import { SplashScreen } from "@/components/splash-screen";
import { NetworkStatus } from "@/components/network-status";
import { Suspense, useEffect, useRef } from "react";
import { UserNav } from "@/components/user-nav";
import { TellerButton } from "@/components/teller-button";
import { Toaster } from "@/components/ui/sonner";
import { SyncProgressBar } from "@/components/sync-progress-bar";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useSyncJob } from "@/hooks/use-sync-job";

interface LayoutProps {
  children: React.ReactNode;
  showTellerButton?: boolean;
}

export function Layout({ children, showTellerButton = true }: LayoutProps) {
  const { user, isFetched } = useCurrentUser();
  const syncJob = useSyncJob();
  const didBootstrapRef = useRef(false);

  useEffect(() => {
    if (didBootstrapRef.current) return;
    if (!isFetched || !user) return;
    didBootstrapRef.current = true;
    void syncJob.bootstrap(true);
  }, [isFetched, syncJob, user]);

  const shouldShowSyncBar = syncJob.isVisible;

  return (
    <div className="flex min-h-screen flex-col">
      <SplashScreen />
      <SyncProgressBar
        status={syncJob.status}
        progressPct={syncJob.progressPct}
        step={syncJob.step}
        error={syncJob.error}
        message={syncJob.message}
        isVisible={shouldShowSyncBar}
      />
      <header
        className={`sticky z-40 border-b bg-background safe-area-top ${
          shouldShowSyncBar ? "top-[56px]" : "top-0"
        }`}
      >
        <div className="container px-3 md:px-8 flex h-16 items-center justify-between py-4">
          <div className="flex items-center md:hidden">
            <Logo />
          </div>
          <MainNav />
          <UserNav />
        </div>
      </header>
      <main className="flex-1 container px-6 md:px-12 py-14 md:py-20 pb-32 md:pb-32 flex flex-col">
        <Suspense
          fallback={
            <div className="flex items-center justify-center min-h-[400px]">
              <div className="flex flex-col items-center gap-4">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                <p className="text-sm text-muted-foreground">Carregando...</p>
              </div>
            </div>
          }
        >
          <div className="flex-1 flex flex-col w-full md:w-1/2 md:mx-auto">
            {children}
          </div>
        </Suspense>
      </main>
      {showTellerButton && (
        <div className="fixed bottom-9 md:bottom-12 left-1/2 transform -translate-x-1/2 z-50">
          <TellerButton />
        </div>
      )}
      <PWAInstallPrompt />
      <NetworkStatus />
      <Toaster />
    </div>
  );
}
