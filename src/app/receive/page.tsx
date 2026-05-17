"use client";

import { ArrowDown, Plus } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { withAuth } from "@/hoc/withAuth";

function ReceivePage() {
  const router = useRouter();
  const handleCreateChargeClick = () => {};

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <TitleHeader
            titleText="Receber"
            backButtonFunction={() => router.push("/")}
            rightIconButton={{
              ariaLabel: "Criar cobrança",
              icon: Plus,
              onClick: handleCreateChargeClick,
            }}
          />
        </div>

        <EmptyState
          icon={
            <ArrowDown
              className="h-6 w-6 text-muted-foreground"
              strokeWidth={1.85}
            />
          }
          titleText="Receber Pix"
          bodyText="Receba pagamentos e organize suas cobranças"
          ctaText="+ Criar cobrança"
          ctaFunction={handleCreateChargeClick}
        />
      </div>
    </Layout>
  );
}

export default withAuth(ReceivePage);
