"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { PixDashboard } from "@/components/pix-dashboard";

function PixPage() {
  return (
    <Layout>
      <PixDashboard />
    </Layout>
  );
}

export default withAuth(PixPage);
