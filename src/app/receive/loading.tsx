import { Layout } from "@/components/layout";
import { TitleHeaderSkeleton } from "@/components/title-header-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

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
          <TitleHeaderSkeleton titleWidthClassName="w-28" withRightAction />
        </div>

        <EmptyStateSkeleton />
      </div>
    </Layout>
  );
}
