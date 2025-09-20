"use client";

import type React from "react";
import { MainNav } from "@/components/main-nav";
import { MobileNav } from "@/components/mobile-nav";
import { Logo } from "@/components/logo";
import { PWAInstallPrompt } from "@/components/pwa-install-prompt";
import { SplashScreen } from "@/components/splash-screen";
import { NetworkStatus } from "@/components/network-status";
import { Suspense } from "react";
import { UserNav } from "@/components/user-nav";
import { usePathname } from "next/navigation";
import { useCurrentUser } from "@/hooks/use-current-user";

interface DashboardShellProps {
  children: React.ReactNode;
}

export function DashboardShell({ children }: DashboardShellProps) {
  const pathname = usePathname();
  const hideMobileNavInPages = [
    "/welcome",
    "/conectar-banco",
    "/conectar-banco/callback",
  ];
  const showMobileNav = !hideMobileNavInPages.includes(pathname);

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
      <main className="flex-1 container px-3 md:px-8 py-6 pb-20 md:pb-6 flex flex-col">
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
          <div className="flex-1 flex flex-col w-full lg:w-1/2 lg:mx-auto">
            {children}
          </div>
        </Suspense>
      </main>
      {showMobileNav && <MobileNav />}
      <PWAInstallPrompt />
      <NetworkStatus />
    </div>
  );
}
