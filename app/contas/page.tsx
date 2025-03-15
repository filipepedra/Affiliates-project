"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import { ConnectedBanksList } from "@/components/connected-banks-list";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";

function AccountsPage() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Contas Bancárias</h1>
        <p className="text-muted-foreground">
          Gerencie suas contas bancárias conectadas via Open Finance
        </p>

        <ConnectedBanksList />
        <BankAccountsOverview />
      </div>
    </DashboardShell>
  );
}

export default withAuth(AccountsPage);
