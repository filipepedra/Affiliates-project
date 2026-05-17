import { Layout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";

function HeaderSkeleton() {
  return (
    <div className="mt-2 grid w-full grid-cols-[minmax(2rem,max-content)_minmax(0,1fr)_minmax(2rem,max-content)] items-center gap-3 lg:gap-4">
      <div className="flex min-w-0 items-center justify-start">
        <Skeleton className="h-12 w-12 rounded-full" />
      </div>
      <div className="flex justify-center">
        <Skeleton className="h-8 w-28" />
      </div>
      <div className="flex min-w-0 items-center justify-end">
        <Skeleton className="h-12 w-12 rounded-full" />
      </div>
    </div>
  );
}

function EmptyStateSkeleton() {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <Skeleton className="mb-6 h-14 w-14 rounded-full" />
      <Skeleton className="h-7 w-32" />
      <div className="mt-2 flex w-full max-w-sm flex-col items-center gap-2">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-4/5" />
      </div>
      <div className="mt-6 flex justify-center">
        <Skeleton className="h-10 w-36 rounded-md" />
      </div>
    </div>
  );
}

export default function ReceiveLoading() {
  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-2">
          <HeaderSkeleton />
        </div>

        <EmptyStateSkeleton />
      </div>
    </Layout>
  );
}
