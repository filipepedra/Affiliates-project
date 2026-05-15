"use client";

import { useEffect } from "react";
import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { ConnectedConsentList } from "@/components/connected-consent-list";
import { ConnectAccount } from "@/components/connect-account";
import { useConsents } from "@/hooks/use-consents";

function BankConnectionsPage() {
  const { approvedConsents, syncConsents } = useConsents();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();

  // Sincronizar consentimentos sempre que o usuário acessar a página
  useEffect(() => {
    syncConsents();
  }, [syncConsents]);

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader titleText="Conexões" backButtonFunction={safeBack} />
      )}
      <div className="space-y-10">
        {!isMobileApp && (
          <h1 className="text-3xl font-bold">Conexões bancos</h1>
        )}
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
