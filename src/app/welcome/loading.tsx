import { DashboardShell } from "@/components/dashboard-shell";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <DashboardShell>
      <div className="w-full max-w-md">
        <div className="space-y-4">
          <div className="space-y-2 text-center">
            <Skeleton className="h-9 w-[300px] mx-auto" />
            <Skeleton className="h-4 w-[400px] mx-auto" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
