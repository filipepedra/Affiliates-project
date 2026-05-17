"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { ArrowDown as FeatherArrowDown } from "react-feather";
import { EmptyState } from "@/components/empty-state";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { withAuth } from "@/hoc/withAuth";

function ReceivePage() {
  const router = useRouter();

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <TitleHeader
            titleText="Receber"
            backButtonFunction={() => router.push("/")}
            rightIconButton={{
              ariaLabel: "Criar cobrança",
              icon: <Plus size={22} className="text-black" aria-hidden />,
              onClick: () => {},
            }}
          />
        </div>

        <EmptyState
          icon={<FeatherArrowDown strokeWidth={1.85} />}
          titleText="Receber Pix"
          bodyText="Receba pagamentos e organize suas cobranças"
          ctaText="+ Criar cobrança"
          ctaFunction={() => {}}
        />
      </div>
    </Layout>
  );
}

export default withAuth(ReceivePage);
