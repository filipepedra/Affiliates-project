"use client";

import { DashboardShell } from "@/components/dashboard-shell";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import { RecentTransactions } from "@/components/recent-transactions";
import { SpendingCategories } from "@/components/spending-categories";
import { withAuth } from "@/hoc/withAuth";
import { useQuery } from "@tanstack/react-query";
import { getCurrentUser } from "@/lib/api";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";

function DashboardPage() {
  const router = useRouter();
  const { data: user, isLoading } = useQuery({
    queryKey: ["user"],
    queryFn: getCurrentUser,
  });

  // If user exists but has no CPF, redirect to welcome page
  if (!isLoading && (!user || !user?.cpf)) {
    router.push("/welcome");
  }

  // Show loading state while fetching user data
  if (isLoading) {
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
      <WelcomeBanner />
      <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        <BankAccountsOverview />
        <CreditCardsOverview />
        <SpendingCategories />
      </div>
      <RecentTransactions />
    </DashboardShell>
  );
}

export default withAuth(DashboardPage);
