import { DashboardShell } from "@/components/dashboard-shell";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <DashboardShell>
      <Skeleton className="h-[500px] w-full" />
    </DashboardShell>
  );
}
