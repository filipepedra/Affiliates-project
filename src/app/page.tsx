"use client";

import { DashboardShell } from "@/components/dashboard-shell";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
// import { RecentTransactions } from "@/components/recent-transactions";
import { withAuth } from "@/hoc/withAuth";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useConsents } from "@/hooks/use-consents";
import { useAccounts } from "@/hooks/use-accounts";
import { useEffect, useRef } from "react";
import { Progress } from "@/components/ui/progress";
import { useSyncTransactions } from "@/hooks/use-sync-transactions";

function DashboardPage() {
  const router = useRouter();
  const { user, isFetched, isLoading } = useCurrentUser();
  const { consents, approvedConsents, isLoadingConsents, isFetchedConsents } =
    useConsents();
  const {
    accounts,
    syncAccounts,
    isSyncingAccounts,
    completedAccounts,
    isFetchedAccounts,
    isLoadingAccounts,
  } = useAccounts();
  const { sync1YearTransactions } = useSyncTransactions();
  const hasSyncedAccounts = useRef(false);

  // Calculate sync progress
  const totalSyncs = approvedConsents?.length ?? 0;
  const completedSyncs = completedAccounts.size;
  // If there are no completed syncs, show 10% progress
  const progress =
    totalSyncs > 0 ? (completedSyncs / totalSyncs || 0.1) * 100 : 0;

  // If user exists but has no CPF, redirect to welcome page
  if (isFetched && (!user || !user?.cpf)) {
    router.push("/welcome");
  }

  // Only redirect to connect bank page if user has a CPF and has no consents
  if (!!user?.cpf && !isLoadingConsents && consents?.length === 0) {
    router.push("/conectar-banco");
  }

  // Sync accounts when consents are fetched and approved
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
        syncAccounts(consent.id);
      });
    }
  }, [isFetchedConsents, approvedConsents, syncAccounts, isFetchedAccounts]);

  useEffect(() => {
    // Sync transactions only if all accounts have been synced
    if (
      isFetchedAccounts &&
      !isSyncingAccounts &&
      totalSyncs === completedAccounts.size
    ) {
      accounts.forEach((account) => {
        // Initialize transactions sync if account has never fetched transactions
        if (!account.lastTransactionUpdate) {
          sync1YearTransactions(account);
        }
      });
    }
  }, [
    isFetchedAccounts,
    completedAccounts,
    isSyncingAccounts,
    accounts,
    sync1YearTransactions,
    totalSyncs,
  ]);

  // Show loading state while fetching user data or while accounts are loading
  if (isLoading || isLoadingAccounts) {
    return (
      <DashboardShell>
        <div className="space-y-6">
          <Skeleton className="h-[120px] w-full" />
          <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
          </div>
          <Skeleton className="h-[400px]" />
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell>
      {approvedConsents?.length === 0 && <WelcomeBanner />}
      {isSyncingAccounts && (
        <div className="space-y-3 mb-4">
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
      )}
      <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        <BankAccountsOverview />
      </div>
      {/* <RecentTransactions /> */}
    </DashboardShell>
  );
}

export default withAuth(DashboardPage);
