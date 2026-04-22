"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { Layout } from "@/components/layout";
import { ManualTransactionDrawer } from "@/components/manual-transaction-drawer";
import { TitleHeader } from "@/components/title-header";
import { AnalysisFinancesContent } from "@/components/finances/FinancesView";
import { withAuth } from "@/hoc/withAuth";

function AnalysisPage() {
  const router = useRouter();
  const [isManualTransactionDrawerOpen, setIsManualTransactionDrawerOpen] =
    useState(false);

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <TitleHeader
            titleText="Análises"
            backButtonFunction={() => router.push("/")}
            rightIconButton={{
              ariaLabel: "Adicionar transação",
              icon: (
                <Plus
                  size={22}
                  className="text-black transition group-hover:text-primary"
                  aria-hidden
                />
              ),
              onClick: () => setIsManualTransactionDrawerOpen(true),
            }}
          />
        </div>

        <AnalysisFinancesContent />
        <ManualTransactionDrawer
          open={isManualTransactionDrawerOpen}
          onOpenChange={setIsManualTransactionDrawerOpen}
        />
      </div>
    </Layout>
  );
}

export default withAuth(AnalysisPage);
