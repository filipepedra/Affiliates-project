"use client";

import { Layout } from "@/components/layout";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { EmptyState } from "@/components/empty-state";
import { withAuth } from "@/hoc/withAuth";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useConsents } from "@/hooks/use-consents";
import { useAccounts } from "@/hooks/use-accounts";
import { useEffect, useMemo } from "react";
import { useToast } from "@/hooks/use-toast";
import { ArrowsClockwise, Bank } from "@phosphor-icons/react";
import { resolveHomeConsentState } from "@/lib/consents/home-state";
import { usePostHog } from "posthog-js/react";
import { useAuth } from "@clerk/nextjs";
import { POSTHOG_MOBILE_BRIDGE_DASHBOARD_MOUNTED } from "@/lib/mobile-bridge-observability";

function DashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const posthog = usePostHog();
  const { isLoaded, isSignedIn } = useAuth();
  const { user, isFetched, isLoading } = useCurrentUser();

  const { consents, isLoadingConsents } = useConsents();
  const { isLoadingAccounts } = useAccounts();
  const homeConsentState = useMemo(
    () => resolveHomeConsentState({ consents, isLoadingConsents }),
    [consents, isLoadingConsents]
  );

  // Verificar se há parâmetros de erro na URL (redirecionamento do middleware admin)
  useEffect(() => {
    const error = searchParams.get("error");
    if (error === "access-denied") {
      toast({
        title: "Acesso Negado",
        description:
          "Você não tem permissão para acessar a área administrativa.",
        variant: "destructive",
      });
      // Limpar o parâmetro de erro da URL
      router.replace("/");
    } else if (error === "auth-error") {
      toast({
        title: "Erro de Autenticação",
        description:
          "Ocorreu um erro ao verificar suas permissões. Tente novamente.",
        variant: "destructive",
      });
      // Limpar o parâmetro de erro da URL
      router.replace("/");
    }
  }, [searchParams, toast, router]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    const bridgeWindow = window as Window & { ReactNativeWebView?: unknown };
    if (!bridgeWindow.ReactNativeWebView) return;
    posthog.capture(POSTHOG_MOBILE_BRIDGE_DASHBOARD_MOUNTED);
  }, [isLoaded, isSignedIn, posthog]);

  // If user exists but has no CPF, redirect to welcome page
  if (isFetched && (!user || !user?.cpf)) {
    router.push("/welcome");
  }

  // Sync now handled by the global sync job; the dashboard only reads cached data.

  const shouldShowLoadingSkeleton =
    isLoading ||
    homeConsentState.state === "loading" ||
    (homeConsentState.state === "ready" && isLoadingAccounts);

  if (shouldShowLoadingSkeleton) {
    return (
      <Layout>
        <div className="space-y-6">
          <Skeleton className="h-[120px] w-full" />
          <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
          </div>
          <Skeleton className="h-[400px]" />
        </div>
      </Layout>
    );
  }

  const isPrincipalEmptyState =
    homeConsentState.state === "first_connection" ||
    homeConsentState.state === "reconnect";

  return (
    <Layout showTellerButton={!isPrincipalEmptyState}>
      <div
        className={
          isPrincipalEmptyState
            ? "flex flex-1 flex-col justify-center"
            : "h-full flex flex-col"
        }
      >
        <div
          className={homeConsentState.state === "ready" ? "flex-1" : undefined}
        >
          {homeConsentState.state === "first_connection" && (
            <EmptyState
              icon={<Bank />}
              titleText="Conecte sua primeira conta"
              bodyText="Conecte seu banco para começar a acompanhar suas finanças no Teller."
              ctaText="Conectar banco"
              ctaFunction={() => router.push("/conectar-banco")}
            />
          )}

          {homeConsentState.state === "reconnect" && (
            <EmptyState
              icon={<ArrowsClockwise />}
              titleText="Reconectar bancos"
              bodyText="Suas conexões precisam ser refeitas para voltar a carregar seus dados na Teller."
              ctaText="Reconectar"
              ctaFunction={() => router.push("/nova-conexao")}
            />
          )}

          {homeConsentState.state === "ready" && <BankAccountsOverview />}
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(DashboardPage);
