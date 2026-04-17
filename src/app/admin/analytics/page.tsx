"use client";

import { useMemo } from "react";
import { Layout } from "@/components/layout";
import { SummaryCard } from "@/components/admin/analytics/summary-card";
import { CategoryMonthlyDistributionTable } from "@/components/admin/analytics/category-monthly-distribution-table";
import { CategoryMonthlyTable } from "@/components/admin/analytics/category-monthly-table";
import { VariationTable } from "@/components/admin/analytics/variation-table";
import { InvestmentsTable } from "@/components/admin/analytics/investments-table";
import { IncomeTransactionsSection } from "@/components/admin/analytics/income-transactions-section";
import { AnalyticsSkeleton } from "@/components/admin/analytics/analytics-skeleton";
import { useAdminUnifiedTransactions } from "@/hooks/use-admin-unified-transactions";
import { useAdminInvestments } from "@/hooks/use-admin-investments";
import { useAdminIncomeBreakdown } from "@/hooks/use-admin-income-breakdown";
import { useAdminUserSelection } from "@/hooks/use-admin-user-selection";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import { buildCategoryAnalytics } from "@/lib/analytics/category-analytics";
import { CategoryMonthlySnapshot } from "@/components/admin/analytics/category-monthly-distribution-table";

export default function AdminAnalyticsPage() {
  const {
    users,
    selectedUserId,
    selectedUser,
    setSelectedUserId,
    isInitialLoading,
    initialLoadError,
    invalidUrlUserMessage,
    isSelectionReady,
  } = useAdminUserSelection();

  const {
    data: expenseSummary,
    isLoading: isSummaryLoading,
    isFetching: isSummaryFetching,
  } = useAdminUnifiedTransactions("expenses", selectedUserId);

  const { data: investmentData = [], isLoading: isInvestmentsLoading } =
    useAdminInvestments(selectedUserId);
  const {
    data: incomeBreakdown,
    isLoading: isIncomeBreakdownLoading,
    error: incomeBreakdownError,
  } = useAdminIncomeBreakdown(selectedUserId);

  const categoryAnalytics = useMemo(
    () => buildCategoryAnalytics(expenseSummary),
    [expenseSummary]
  );

  const topVariations = useMemo(() => {
    return [...categoryAnalytics]
      .filter(
        category =>
          category.historicalAverage > 0 || category.currentMonthValue > 0
      )
      .sort((a, b) => Math.abs(b.absoluteChange) - Math.abs(a.absoluteChange))
      .slice(0, 6);
  }, [categoryAnalytics]);

  const topPercentageVariations = useMemo(() => {
    return [...categoryAnalytics]
      .filter(category => category.percentageChange !== null)
      .sort(
        (a, b) =>
          Math.abs(b.percentageChange ?? 0) - Math.abs(a.percentageChange ?? 0)
      )
      .slice(0, 6);
  }, [categoryAnalytics]);

  const expenseMonths = expenseSummary?.categoriesByMonth || [];

  const categoryMonthlyRows = useMemo(() => {
    return [...categoryAnalytics]
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [categoryAnalytics]);

  const expenseLastMonth = expenseSummary?.monthlyTotals.at(-1)?.total || 0;
  const regularEntriesTotal =
    incomeBreakdown?.regularTransactions.reduce(
      (sum, tx) => sum + tx.amount,
      0
    ) || 0;
  const salaryEntriesTotal =
    incomeBreakdown?.salaryTransactions.reduce(
      (sum, tx) => sum + tx.amount,
      0
    ) || 0;
  const adjustedIncomeLastMonth = regularEntriesTotal + salaryEntriesTotal;
  const investmentLastMonthNet = investmentData.at(-1)?.net || 0;

  const categoryMonthlySnapshot = useMemo<CategoryMonthlySnapshot[]>(() => {
    const latestMonth = expenseSummary?.categoriesByMonth.at(-1);
    if (!latestMonth) {
      return [];
    }

    return latestMonth.categories
      .map(category => {
        const amount = category.value;
        const expensesPercent =
          expenseLastMonth > 0 ? (amount / expenseLastMonth) * 100 : 0;
        const salaryPercent =
          salaryEntriesTotal > 0 ? (amount / salaryEntriesTotal) * 100 : 0;

        return {
          name: category.name,
          amount,
          expensesPercent,
          salaryPercent,
        };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [expenseSummary, expenseLastMonth, salaryEntriesTotal]);

  const isLoadingAny =
    isSummaryLoading ||
    isSummaryFetching ||
    isInvestmentsLoading ||
    isIncomeBreakdownLoading;
  const shouldRenderSelectedUserContent =
    !!selectedUserId && isSelectionReady && !!selectedUser;

  return (
    <div className="md:[&_main>div]:!w-full md:[&_main>div]:max-w-[1400px] md:[&_main>div]:mx-auto">
      <Layout showTellerButton={false}>
        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight">
              Análises Financeiras (Admin)
            </h1>
            <p className="text-sm text-muted-foreground">
              Gere métricas automáticas por usuário para entender gastos, médias
              por categoria e variações relevantes dos últimos 6 meses.
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Selecione o usuário analisado</CardTitle>
              <CardDescription>
                Todos os dados abaixo são calculados em cima das transações
                consolidadas disponíveis para o usuário escolhido.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isInitialLoading ? (
                <Skeleton className="h-9 w-full" />
              ) : initialLoadError ? (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  Não foi possível carregar a lista de usuários.
                </div>
              ) : (
                <Select
                  value={selectedUserId}
                  onValueChange={setSelectedUserId}
                  disabled={users.length === 0}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione um usuário" />
                  </SelectTrigger>
                  <SelectContent>
                    {users.map(user => (
                      <SelectItem key={user.id} value={user.id}>
                        {user.email}
                        {user.name ? ` — ${user.name}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {invalidUrlUserMessage ? (
                <p className="text-sm text-destructive">
                  {invalidUrlUserMessage}
                </p>
              ) : null}
            </CardContent>
          </Card>

          {shouldRenderSelectedUserContent ? (
            <div className="space-y-6">
              {isLoadingAny ? (
                <AnalyticsSkeleton />
              ) : incomeBreakdownError ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-destructive">
                    Não foi possível carregar as receitas deste usuário.
                  </CardContent>
                </Card>
              ) : categoryAnalytics.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-muted-foreground">
                    Nenhuma despesa encontrada para o período analisado.
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                    <SummaryCard
                      label="Despesas - último mês"
                      value={formatCurrency(expenseLastMonth)}
                      helper="Somatório das despesas do mês mais recente"
                    />
                    <SummaryCard
                      label="Receitas - último mês"
                      value={formatCurrency(adjustedIncomeLastMonth)}
                      helper="Créditos do período (com salários same-holder)"
                    />
                    <SummaryCard
                      label="Investimentos - último mês"
                      value={formatCurrency(investmentLastMonthNet)}
                      helper="Investido menos resgatado no período"
                    />
                    <SummaryCard
                      label="Categorias com alta variação"
                      value={topVariations.length}
                      helper="Top 6 categorias com maior desvio da média"
                    />
                  </div>

                  <CategoryMonthlyDistributionTable
                    categories={categoryMonthlySnapshot}
                  />

                  <CategoryMonthlyTable
                    months={expenseMonths.map(month => ({
                      key: month.month,
                      label: month.label,
                    }))}
                    rows={categoryMonthlyRows}
                  />

                  <div className="grid gap-4 lg:grid-cols-2">
                    <VariationTable
                      title="Maiores variações absolutas"
                      description="Diferença do último mês vs. média"
                      variations={topVariations}
                    />
                    <VariationTable
                      title="Maiores variações percentuais"
                      description="Percentual do último mês vs. média"
                      variations={topPercentageVariations}
                      showPercentageOnly
                    />
                  </div>

                  <IncomeTransactionsSection
                    periodLabel={incomeBreakdown?.period.label}
                    regularTransactions={
                      incomeBreakdown?.regularTransactions || []
                    }
                    salaryTransactions={
                      incomeBreakdown?.salaryTransactions || []
                    }
                  />

                  <InvestmentsTable data={investmentData} />
                </>
              )}
            </div>
          ) : !selectedUserId ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Escolha um usuário para visualizar as análises automáticas.
              </CardContent>
            </Card>
          ) : null}
        </div>
      </Layout>
    </div>
  );
}
