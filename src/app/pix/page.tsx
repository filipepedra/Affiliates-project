"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { PixDashboard } from "@/components/pix-dashboard";

function PixPage() {
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();

  return (
    <Layout>
      {isMobileApp && (
        <TitleHeader titleText="PIX" backButtonFunction={safeBack} />
      )}
      <PixDashboard />
    </Layout>
  );
}

export default withAuth(PixPage);
