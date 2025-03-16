"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import { ConnectBankForm } from "@/components/connect-bank-form";

function ConnectBankPage() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Conectar Banco</h1>
        <p className="text-muted-foreground">
          Conecte sua conta bancária via Open Finance
        </p>

        <ConnectBankForm />
      </div>
    </DashboardShell>
  );
}

export default withAuth(ConnectBankPage);
