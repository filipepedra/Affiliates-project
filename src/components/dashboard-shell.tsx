"use client";

import type React from "react";
import { MainNav } from "@/components/main-nav";
import { MobileNav } from "@/components/mobile-nav";
import { Logo } from "@/components/logo";
import { PWAInstallPrompt } from "@/components/pwa-install-prompt";
import { SplashScreen } from "@/components/splash-screen";
import { NetworkStatus } from "@/components/network-status";
import { Suspense, useState } from "react";
import { UserButton } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { useCurrentUser } from "@/hooks/use-current-user";
import { AccessLevel } from "@prisma/client";
import { Button } from "./ui/button";
import { RefreshCw } from "lucide-react";
import { syncAllAccounts } from "@/lib/api";
import { toast } from "@/hooks/use-toast";

interface DashboardShellProps {
  children: React.ReactNode;
}

export function DashboardShell({ children }: DashboardShellProps) {
  const { user } = useCurrentUser();
  const pathname = usePathname();
  const hideMobileNavInPages = [
    "/welcome",
    "/conectar-banco",
    "/conectar-banco/callback",
  ];
  const showMobileNav = !hideMobileNavInPages.includes(pathname);
  const [disabledSync, setDisabledSync] = useState(false);

  const handleSyncAllAccounts = async () => {
    try {
      setDisabledSync(true);
      const response = await syncAllAccounts();

      if (response.status === "completed") {
        toast({
          title: "Sincronização concluída",
          description: response.message,
        });
      } else {
        toast({
          title: "Erro ao sincronizar todas as contas",
          description: response.message,
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error(error);
      toast({
        title: "Erro ao sincronizar todas as contas",
        description:
          error instanceof Error ? error.message : "Erro desconhecido",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <SplashScreen />
      <header className="sticky top-0 z-40 border-b bg-background safe-area-top">
        <div className="container px-3 md:px-8 flex h-16 items-center justify-between py-4">
          <div className="flex items-center md:hidden">
            <Logo />
          </div>
          <MainNav />
          {user?.accessLevel === AccessLevel.ADMIN && (
            <Button
              className="w-auto px-2"
              variant="outline"
              size="icon"
              onClick={handleSyncAllAccounts}
              disabled={disabledSync}
            >
              <RefreshCw className="w-4 h-4" />
              {disabledSync
                ? "Refresh page to resync"
                : "ADMIN: Sync ALL accounts"}
            </Button>
          )}
          <UserButton />
        </div>
      </header>
      <main className="flex-1 container px-3 md:px-8 py-6 pb-20 md:pb-6">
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
          {children}
        </Suspense>
      </main>
      {showMobileNav && <MobileNav />}
      <PWAInstallPrompt />
      <NetworkStatus />
      <footer className="border-t py-6 hidden md:block">
        <div className="container px-3 md:px-8 flex flex-col items-center justify-between gap-4 md:h-16 md:flex-row">
          <p className="text-center text-sm text-muted-foreground md:text-left">
            &copy; {new Date().getFullYear()} Teller. Todos os direitos
            reservados.
          </p>
        </div>
      </footer>
    </div>
  );
}
