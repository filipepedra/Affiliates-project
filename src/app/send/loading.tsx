import { Layout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";

function HeaderSkeleton() {
  return (
    <div className="mt-2 grid w-full grid-cols-[minmax(2rem,max-content)_minmax(0,1fr)_minmax(2rem,max-content)] items-center gap-3 lg:gap-4">
      <div className="flex min-w-0 items-center justify-start">
        <Skeleton className="h-12 w-12 rounded-full" />
      </div>
      <div className="flex justify-center">
        <Skeleton className="h-8 w-24" />
      </div>
      <div className="h-12 w-12" />
    </div>
  );
}

function BoxButtonSkeleton() {
  return (
    <div className="rounded-xl border bg-card text-card-foreground shadow-teller-minimal">
      <div className="flex items-center gap-4 py-3 pl-4 pr-3">
        <Skeleton className="h-12 w-12 rounded-full" />
        <div className="flex-1">
          <Skeleton className="h-5 w-40 max-w-full" />
        </div>
        <Skeleton className="h-6 w-6 shrink-0 rounded-full" />
      </div>
    </div>
  );
}

export default function SendLoading() {
  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <HeaderSkeleton />
        </div>

        <div className="grid gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <BoxButtonSkeleton key={`send-box-button-skeleton-${index}`} />
          ))}
        </div>
      </div>
    </Layout>
  );
}
