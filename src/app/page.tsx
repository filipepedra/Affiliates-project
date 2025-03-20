"use client";

import { DashboardShell } from "@/components/dashboard-shell";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { RecentTransactions } from "@/components/recent-transactions";
import { withAuth } from "@/hoc/withAuth";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useConsents } from "@/hooks/use-consents";
import { useAccounts } from "@/hooks/use-accounts";
import { useEffect, useRef } from "react";
import { Progress } from "@/components/ui/progress";

function DashboardPage() {
  const router = useRouter();
  const { user, isLoading } = useCurrentUser();
  const { consents, approvedConsents, isLoadingConsents, isFetchedConsents } =
    useConsents();
  const {
    syncAccounts,
    syncingConsents,
    completedConsents,
    isFetchedAccounts,
  } = useAccounts();
  const hasSyncedAccounts = useRef(false);

  // If user exists but has no CPF, redirect to welcome page
  if (!isLoading && (!user || !user?.cpf)) {
    router.push("/welcome");
  }

  if (!isLoading && !isLoadingConsents && consents?.length === 0) {
    router.push("/conectar-banco");
  }

  useEffect(() => {
    if (
      isFetchedConsents &&
      approvedConsents &&
      approvedConsents.length > 0 &&
      !hasSyncedAccounts.current &&
      isFetchedAccounts
    ) {
      hasSyncedAccounts.current = true;
      approvedConsents.forEach((consent) => {
        syncAccounts(consent.consentId);
      });
    }
  }, [isFetchedConsents, approvedConsents, syncAccounts, isFetchedAccounts]);

  // Calculate sync progress
  const totalSyncs = approvedConsents?.length ?? 0;
  const completedSyncs = completedConsents.size;
  const progress =
    // If there are no completed syncs, show 10% progress
    totalSyncs > 0 ? (completedSyncs / totalSyncs || 0.1) * 100 : 0;

  // Show loading state while fetching user data or while any consent is being synced
  if (isLoading || isLoadingConsents || syncingConsents.size > 0) {
    return (
      <DashboardShell>
        <div className="space-y-6">
          <Skeleton className="h-[120px] w-full" />
          <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
          </div>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                Sincronizando contas bancárias...
              </p>
              <p className="text-sm text-muted-foreground">
                {completedSyncs} de {totalSyncs} concluído
              </p>
            </div>
            <Progress value={progress} className="w-full" />
          </div>
          <Skeleton className="h-[400px]" />
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell>
      {approvedConsents?.length === 0 && <WelcomeBanner />}
      <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        <BankAccountsOverview />
      </div>
      <RecentTransactions />
    </DashboardShell>
  );
}

export default withAuth(DashboardPage);
