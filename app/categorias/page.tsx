import { DashboardShell } from "@/components/dashboard-shell"
import { CategoryOverview } from "@/components/category-overview"
import { CategoryTransactions } from "@/components/category-transactions"
import { CategoryBudgets } from "@/components/category-budgets"
import { CategoryTrends } from "@/components/category-trends"

export default function CategoriesPage() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Categorias de Gastos</h1>
        <p className="text-muted-foreground">Analise e gerencie seus gastos por categoria</p>

        <CategoryOverview />

        <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
          <CategoryBudgets />
          <CategoryTrends />
        </div>

        <CategoryTransactions />
      </div>
    </DashboardShell>
  )
}

