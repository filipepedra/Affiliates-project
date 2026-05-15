"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { CategoryOverview } from "@/components/category-overview";
import { CategoryTransactions } from "@/components/category-transactions";
import { CategoryBudgets } from "@/components/category-budgets";
import { CategoryTrends } from "@/components/category-trends";
import { SpendingCategories } from "@/components/spending-categories";

function CategoriesPage() {
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();

  return (
    <Layout>
      {isMobileApp && (
        <TitleHeader titleText="Categorias" backButtonFunction={safeBack} />
      )}
      <div className="space-y-6">
        {!isMobileApp && (
          <>
            <h1 className="text-3xl font-bold">Categorias de Gastos</h1>
            <p className="text-muted-foreground">
              Visualize seus gastos por categoria
            </p>
          </>
        )}

        <SpendingCategories />

        <CategoryOverview />

        <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
          <CategoryBudgets />
          <CategoryTrends />
        </div>

        <CategoryTransactions />
      </div>
    </Layout>
  );
}

export default withAuth(CategoriesPage);
