"use client";

import { Layout } from "@/components/layout";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { ConsentReauthorizationBanner } from "@/components/consent-reauth-banner";
import { withAuth } from "@/hoc/withAuth";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useConsents } from "@/hooks/use-consents";
import { useAccounts } from "@/hooks/use-accounts";
import { useEffect, useMemo } from "react";
import { useToast } from "@/hooks/use-toast";
import { SerializedConsent } from "@/lib/serializers";
import { ConsentStatus } from "@prisma/client";

function DashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { user, isFetched, isLoading } = useCurrentUser();

  const { consents, isLoadingConsents } = useConsents();

  // Memoize approvedConsents to prevent unnecessary useEffect executions
  const approvedConsents = useMemo(
    () => consents.filter(c => c.status === ConsentStatus.AUTHORISED),
    [consents]
  );
  const rejectedConsents = useMemo(() => {
    const grouped = new Map<string, SerializedConsent[]>();

    consents.forEach(consent => {
      const key =
        consent.organization.name?.trim() ||
        consent.brandId ||
        consent.clientId ||
        consent.id;
      const group = grouped.get(key) ?? [];
      group.push(consent);
      grouped.set(key, group);
    });

    const rejectedOnly: SerializedConsent[] = [];

    grouped.forEach(group => {
      if (
        group.length > 0 &&
        group.every(c => c.status === ConsentStatus.REJECTED)
      ) {
        rejectedOnly.push(...group);
      }
    });

    return rejectedOnly;
  }, [consents]);
  const bannerConsents = rejectedConsents;
  const { isLoadingAccounts } = useAccounts();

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

  // If user exists but has no CPF, redirect to welcome page
  if (isFetched && (!user || !user?.cpf)) {
    router.push("/welcome");
  }

  // Only redirect to connect bank page if user has a CPF and has no consents
  if (!!user?.cpf && !isLoadingConsents && consents?.length === 0) {
    router.push("/conectar-banco");
  }

  // Sync now handled by the global sync job; the dashboard only reads cached data.

  // Show loading state while fetching user data or while accounts are loading
  if (isLoading || isLoadingAccounts) {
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

  return (
    <Layout>
      <div className="h-full flex flex-col">
        {approvedConsents?.length === 0 && <WelcomeBanner />}
        {bannerConsents?.length > 0 && (
          <ConsentReauthorizationBanner consents={bannerConsents} />
        )}
        <div className="flex-1">
          <BankAccountsOverview />
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(DashboardPage);
