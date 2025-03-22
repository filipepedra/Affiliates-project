"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import { ConnectedConsentList } from "@/components/connected-consent-list";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { ConnectAccount } from "@/components/connect-account";

function AccountsPage() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Contas Bancárias</h1>
        <p className="text-muted-foreground">
          Gerencie suas contas bancárias conectadas via Open Finance
        </p>
        <div className="flex flex-col gap-4">
          <ConnectAccount className="w-full sm:w-auto" />
          <ConnectedConsentList />
          <BankAccountsOverview />
        </div>
      </div>
    </DashboardShell>
  );
}

export default withAuth(AccountsPage);
