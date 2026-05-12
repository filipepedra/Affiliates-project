"use client";

import { Layout } from "@/components/layout";
import { Spinner } from "@/components/ui/spinner";

export function HomeLoadingSkeleton() {
  return (
    <Layout>
      <div
        className="flex flex-1 items-center justify-center"
        data-testid="home-loading-spinner"
      >
        <Spinner size="lg" />
      </div>
    </Layout>
  );
}
