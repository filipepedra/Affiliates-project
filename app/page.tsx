"use client";

import { DashboardShell } from "@/components/dashboard-shell";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import { RecentTransactions } from "@/components/recent-transactions";
import { SpendingCategories } from "@/components/spending-categories";
import { withAuth } from "@/hoc/withAuth";

function DashboardPage() {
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
