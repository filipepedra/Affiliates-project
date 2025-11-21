"use client";

import type React from "react";
import { MainNav } from "@/components/main-nav";
import { Logo } from "@/components/logo";
import { PWAInstallPrompt } from "@/components/pwa-install-prompt";
import { SplashScreen } from "@/components/splash-screen";
import { NetworkStatus } from "@/components/network-status";
import { Suspense } from "react";
import { UserNav } from "@/components/user-nav";
import { TellerButton } from "@/components/teller-button";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

interface LayoutProps {
  children: React.ReactNode;
  showTellerButton?: boolean;
  contentClassName?: string;
}

export function Layout({
  children,
  showTellerButton = true,
  contentClassName,
}: LayoutProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <SplashScreen />
      <header className="sticky top-0 z-40 border-b bg-background safe-area-top">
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
          <div
            className={cn(
              "flex-1 flex flex-col w-full md:w-1/2 md:mx-auto",
              contentClassName
            )}
          >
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
