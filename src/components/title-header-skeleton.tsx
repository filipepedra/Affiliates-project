import { Skeleton } from "@/components/ui/skeleton";

type TitleHeaderSkeletonProps = {
  titleWidthClassName?: string;
  withRightAction?: boolean;
};

export function TitleHeaderSkeleton({
  titleWidthClassName = "w-24",
  withRightAction = false,
}: TitleHeaderSkeletonProps) {
  return (
    <div className="relative mt-2 flex min-h-8 w-full items-center justify-between">
      <div className="flex min-w-8 items-center justify-start">
        <Skeleton className="h-8 w-8 rounded-full" />
      </div>
      <Skeleton
        className={`absolute left-1/2 h-8 max-w-[calc(100%_-_6rem)] -translate-x-1/2 ${titleWidthClassName}`}
      />
      {withRightAction ? (
        <div className="flex min-w-8 items-center justify-end">
          <Skeleton className="h-8 w-8 rounded-full" />
        </div>
      ) : (
        <div className="h-8 w-8" />
      )}
    </div>
  );
}
