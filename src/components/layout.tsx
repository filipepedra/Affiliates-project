"use client";

import type React from "react";
import { MainNav } from "@/components/main-nav";
import { Logo } from "@/components/logo";
import { SplashScreen } from "@/components/splash-screen";
import { NetworkStatus } from "@/components/network-status";
import { Suspense } from "react";
import { UserNav } from "@/components/user-nav";
import { TellerButton } from "@/components/teller-button";
import { SyncProgressBar } from "@/components/sync-progress-bar";
import { useSyncJobContext } from "@/contexts/sync-job-context";
import { MobileBridgeAuthEmitter } from "@/components/mobile-bridge-auth-emitter";
import { BridgeTimeoutGuard } from "@/components/bridge-timeout-guard";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { usePathname } from "next/navigation";

interface LayoutProps {
  children: React.ReactNode;
  showTellerButton?: boolean;
}

export function Layout({ children, showTellerButton = true }: LayoutProps) {
  const syncJob = useSyncJobContext();
  const shouldShowSyncBar = syncJob.isVisible;
  const pathname = usePathname();
  const isMobileApp = useIsMobileApp();
  const isHomeRoute = pathname === "/";
  const shouldHideHeader = isMobileApp && !isHomeRoute;
  const mobileTopPadding = shouldHideHeader
    ? shouldShowSyncBar
      ? "pt-16"
      : "pt-6"
    : "pt-14";
  const mainTopPadding = `${mobileTopPadding} md:pt-20`;

  return (
    <div className="flex min-h-screen flex-col bg-[#FBFCFC]">
      <MobileBridgeAuthEmitter />
      <BridgeTimeoutGuard />
      <SplashScreen />
      <SyncProgressBar
        status={syncJob.status}
        progressPct={syncJob.progressPct}
        step={syncJob.step}
        error={syncJob.error}
        message={syncJob.message}
        categorizationPhase={syncJob.categorizationPhase}
        isVisible={shouldShowSyncBar}
      />
      {!shouldHideHeader && (
        <header
          className={`sticky z-40 border-b bg-background safe-area-top ${
            shouldShowSyncBar ? "top-[64px]" : "top-0"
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
      )}
      <main
        className={`flex-1 container px-6 md:px-12 ${mainTopPadding} pb-[calc(8rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(8rem+env(safe-area-inset-bottom,0px))] flex flex-col`}
      >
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
        <div
          data-testid="teller-button-wrapper"
          className="fixed bottom-[calc(2.5rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(3rem+env(safe-area-inset-bottom,0px))] left-1/2 transform -translate-x-1/2 z-50"
        >
          <TellerButton />
        </div>
      )}
      <NetworkStatus />
    </div>
  );
}
