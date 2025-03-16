"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import { PixDashboard } from "@/components/pix-dashboard";

function PixPage() {
  return (
    <DashboardShell>
      <PixDashboard />
    </DashboardShell>
  );
}

export default withAuth(PixPage);
