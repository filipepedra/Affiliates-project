"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import { ConnectedConsentList } from "@/components/connected-consent-list";
import { ConnectAccount } from "@/components/connect-account";
import { useConsents } from "@/hooks/use-consents";

function AccountsPage() {
  const { approvedConsents } = useConsents();

  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Conexões bancos</h1>
        <div className="flex flex-col gap-4">
          <ConnectedConsentList />
          {approvedConsents && approvedConsents.length > 0 && (
            <ConnectAccount className="w-full sm:w-auto" />
          )}
        </div>
      </div>
    </DashboardShell>
  );
}

export default withAuth(AccountsPage);
