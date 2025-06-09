import { DashboardShell } from "@/components/dashboard-shell";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-9 w-[200px]" />
          <Skeleton className="h-4 w-[300px]" />
        </div>
        <Skeleton className="h-[200px] w-full" />
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-[100px]" />
            <Skeleton className="h-10 w-[180px]" />
          </div>
          <Skeleton className="h-[400px] w-full" />
        </div>
      </div>
    </DashboardShell>
  );
}
