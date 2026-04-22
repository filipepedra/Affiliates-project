"use client";

import { useRouter } from "next/navigation";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { AnalysisFinancesContent } from "@/components/finances/FinancesView";
import { withAuth } from "@/hoc/withAuth";

function AnalysisPage() {
  const router = useRouter();

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <TitleHeader
            titleText="Análises"
            backButtonFunction={() => router.push("/")}
          />
        </div>

        <AnalysisFinancesContent />
      </div>
    </Layout>
  );
}

export default withAuth(AnalysisPage);
