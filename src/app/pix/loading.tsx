import { Layout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <Layout>
      <Skeleton className="h-[500px] w-full" />
    </Layout>
  );
}
