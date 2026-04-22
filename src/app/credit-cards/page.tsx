"use client";

import { useRouter } from "next/navigation";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { CreditCardsFinancesContent } from "@/components/finances/FinancesView";
import { withAuth } from "@/hoc/withAuth";

function CreditCardsPage() {
  const router = useRouter();

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <TitleHeader
            titleText="Cartões"
            backButtonFunction={() => router.push("/")}
          />
        </div>

        <CreditCardsFinancesContent />
      </div>
    </Layout>
  );
}

export default withAuth(CreditCardsPage);
