"use client";

import {
  ArrowsLeftRight,
  CalendarBlank,
  Note,
  PixLogo,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { BoxButton } from "@/components/box-button";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { withAuth } from "@/hoc/withAuth";

function SendPage() {
  const router = useRouter();
  const handleNoop = () => {};

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <TitleHeader
            titleText="Enviar"
            backButtonFunction={() => router.push("/")}
          />
        </div>

        <div className="grid gap-3">
          <BoxButton
            icon={<PixLogo className="h-6 w-6 text-muted-foreground" />}
            titleText="Pix"
            onClick={handleNoop}
          />
          <BoxButton
            icon={<CalendarBlank className="h-6 w-6 text-muted-foreground" />}
            titleText="Programar Pix"
            onClick={handleNoop}
          />
          <BoxButton
            icon={<ArrowsLeftRight className="h-6 w-6 text-muted-foreground" />}
            titleText="Pix entre suas contas"
            onClick={handleNoop}
          />
          <BoxButton
            icon={<Note className="h-6 w-6 text-muted-foreground" />}
            titleText="Boleto"
            onClick={handleNoop}
          />
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(SendPage);
