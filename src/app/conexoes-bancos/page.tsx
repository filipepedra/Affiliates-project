"use client";

import { useEffect } from "react";
import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { ConnectedConsentList } from "@/components/connected-consent-list";
import { ConnectAccount } from "@/components/connect-account";
import { useConsents } from "@/hooks/use-consents";

function BankConnectionsPage() {
  const { approvedConsents, syncConsents } = useConsents();

  // Sincronizar consentimentos sempre que o usuário acessar a página
  useEffect(() => {
    syncConsents();
  }, [syncConsents]);

  return (
    <Layout showTellerButton={false}>
      <div className="space-y-10">
        <h1 className="text-3xl font-bold">Conexões bancos</h1>
        <div className="flex flex-col gap-10">
          <ConnectedConsentList />
          {approvedConsents && approvedConsents.length > 0 && (
            <ConnectAccount className="w-full sm:w-auto" />
          )}
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(BankConnectionsPage);
