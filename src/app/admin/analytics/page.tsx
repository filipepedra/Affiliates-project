"use client";

import { useMemo, useState } from "react";
import { Layout } from "@/components/layout";
import { useAdminUsers } from "@/hooks/use-admin-users";
import { useAdminUnifiedTransactions } from "@/hooks/use-admin-unified-transactions";
import { UnifiedTransactionData } from "@/hooks/unified-transactions-shared";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency } from "@/lib/utils";
import {
  useAdminInvestments,
  type AdminInvestmentMonthlyData,
} from "@/hooks/use-admin-investments";
import {
  useAdminEntryBreakdown,
  type AdminEntryTransaction,
} from "@/hooks/use-admin-entry-breakdown";

interface CategoryAnalyticsRow {
  name: string;
  total: number;
  monthlyAverage: number;
  participation: number;
  currentMonthValue: number;
  historicalAverage: number;
  absoluteChange: number;
  percentageChange: number | null;
  monthlyValues: number[];
}

export default function AdminAnalyticsPage() {
  const { users, isLoading, error } = useAdminUsers();
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>();

  const {
    data: expenseSummary,
    isLoading: isSummaryLoading,
    isFetching: isSummaryFetching,
  } = useAdminUnifiedTransactions("expenses", selectedUserId);

  const { data: investmentData = [], isLoading: isInvestmentsLoading } =
    useAdminInvestments(selectedUserId);
  const {
    data: entryBreakdown,
    isLoading: isEntriesLoading,
    error: entryError,
  } =
    useAdminEntryBreakdown(selectedUserId);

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
    entryBreakdown?.regularTransactions.reduce(
      (sum, tx) => sum + tx.amount,
      0
    ) || 0;
  const salaryEntriesTotal =
    entryBreakdown?.salaryTransactions.reduce(
      (sum, tx) => sum + tx.amount,
      0
    ) || 0;
  const adjustedIncomeLastMonth = regularEntriesTotal + salaryEntriesTotal;
  const investmentLastMonthNet = investmentData.at(-1)?.net || 0;

  const categoryMonthlySnapshot = useMemo(() => {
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
    isEntriesLoading;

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
              {isLoading ? (
                <Skeleton className="h-9 w-full" />
              ) : error ? (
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
            </CardContent>
          </Card>

          {selectedUserId ? (
            <div className="space-y-6">
            {isLoadingAny ? (
              <AnalyticsSkeleton />
            ) : entryError ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-destructive">
                  Não foi possível carregar as entradas deste usuário.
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
                      label="Entradas - último mês"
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

                  <EntryTransactionsSection
                    periodLabel={entryBreakdown?.period.label}
                    regularTransactions={
                      entryBreakdown?.regularTransactions || []
                    }
                    salaryTransactions={entryBreakdown?.salaryTransactions || []}
                  />

                  <InvestmentsTable data={investmentData} />
                </>
              )}
            </div>
          ) : (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Escolha um usuário para visualizar as análises automáticas.
              </CardContent>
            </Card>
          )}
        </div>
      </Layout>
    </div>
  );
}

function buildCategoryAnalytics(
  summary?: UnifiedTransactionData
): CategoryAnalyticsRow[] {
  if (!summary || summary.categoriesByMonth.length === 0) {
    return [];
  }

  const months = summary.categoriesByMonth.length;
  const categoryNames = new Set<string>();

  summary.categoriesByMonth.forEach(month => {
    month.categories.forEach(category => {
      categoryNames.add(category.name);
    });
  });

  const totalsByCategory: Record<string, number[]> = {};
  categoryNames.forEach(name => {
    totalsByCategory[name] = Array.from({ length: months }, () => 0);
  });

  summary.categoriesByMonth.forEach((month, index) => {
    month.categories.forEach(category => {
      totalsByCategory[category.name][index] = category.value;
    });
  });

  const overallTotal = summary.overallCategories.reduce(
    (sum, category) => sum + category.value,
    0
  );

  return Array.from(categoryNames).map<CategoryAnalyticsRow>(name => {
    const series = totalsByCategory[name] ?? [];
    const total = series.reduce((sum, value) => sum + value, 0);
    const monthlyAverage = months ? total / months : 0;
    const currentMonthValue = series[months - 1] ?? 0;
    const historicalValues = months > 1 ? series.slice(0, -1) : [];
    const historicalAverage = historicalValues.length
      ? historicalValues.reduce((sum, value) => sum + value, 0) /
        historicalValues.length
      : 0;
    const absoluteChange = currentMonthValue - historicalAverage;
    const percentageChange = historicalAverage
      ? (absoluteChange / historicalAverage) * 100
      : null;

    return {
      name,
      total,
      monthlyAverage,
      participation: overallTotal ? (total / overallTotal) * 100 : 0,
      currentMonthValue,
      historicalAverage,
      absoluteChange,
      percentageChange,
      monthlyValues: series,
    };
  });
}

function SummaryCard({
  label,
  value,
  helper,
}: {
  label: string;
  value: string | number;
  helper: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl">{value}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-muted-foreground">{helper}</p>
      </CardContent>
    </Card>
  );
}

type CategoryMonthlySnapshot = {
  name: string;
  amount: number;
  expensesPercent: number;
  salaryPercent: number;
};

function CategoryMonthlyDistributionTable({
  categories,
}: {
  categories: CategoryMonthlySnapshot[];
}) {
  if (!categories.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Gasto por categoria</CardTitle>
        <CardDescription>
          Totais acumulados, % sobre gastos e % sobre salário do último mês
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Categoria</th>
              <th className="px-4 py-2 text-right font-medium">Total (mês)</th>
              <th className="px-4 py-2 text-right font-medium">% gastos</th>
              <th className="px-4 py-2 text-right font-medium">
                % salário (último mês)
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map(category => (
              <tr
                key={category.name}
                className="border-t border-border/50 transition hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-medium">{category.name}</td>
                <td className="px-4 py-2 text-right">
                  {formatCurrency(category.amount)}
                </td>
                <td className="px-4 py-2 text-right text-muted-foreground">
                  {category.expensesPercent.toFixed(1)}%
                </td>
                <td className="px-4 py-2 text-right text-muted-foreground">
                  {category.salaryPercent > 0
                    ? `${category.salaryPercent.toFixed(1)}%`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function CategoryMonthlyTable({
  months,
  rows,
}: {
  months: { key: string; label: string }[];
  rows: CategoryAnalyticsRow[];
}) {
  if (!rows.length || !months.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Média mensal por categoria</CardTitle>
        <CardDescription>
          Comparativo dos últimos 6 ciclos monitorados
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Categoria</th>
              {months.map(month => (
                <th
                  key={month.key}
                  className="px-4 py-2 text-right font-medium"
                >
                  {month.label}
                </th>
              ))}
              <th className="px-4 py-2 text-right font-medium">Média</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr
                key={row.name}
                className="border-t border-border/50 transition hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-medium">{row.name}</td>
                {months.map((_, index) => (
                  <td
                    key={`${row.name}-${index}`}
                    className="px-4 py-2 text-right"
                  >
                    {formatCurrency(row.monthlyValues[index] || 0)}
                  </td>
                ))}
                <td className="px-4 py-2 text-right font-medium">
                  {formatCurrency(row.monthlyAverage)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function VariationTable({
  title,
  description,
  variations,
  showPercentageOnly = false,
}: {
  title: string;
  description: string;
  variations: CategoryAnalyticsRow[];
  showPercentageOnly?: boolean;
}) {
  if (!variations.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Categoria</th>
              {!showPercentageOnly ? (
                <>
                  <th className="px-4 py-2 text-right font-medium">
                    Último mês
                  </th>
                  <th className="px-4 py-2 text-right font-medium">
                    Média histórica
                  </th>
                  <th className="px-4 py-2 text-right font-medium">
                    Diferença
                  </th>
                </>
              ) : null}
              <th className="px-4 py-2 text-right font-medium">Diferença %</th>
            </tr>
          </thead>
          <tbody>
            {variations.map(variation => (
              <tr
                key={variation.name}
                className="border-t border-border/50 transition hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-medium">{variation.name}</td>
                {!showPercentageOnly ? (
                  <>
                    <td className="px-4 py-2 text-right">
                      {formatCurrency(variation.currentMonthValue)}
                    </td>
                    <td className="px-4 py-2 text-right text-muted-foreground">
                      {formatCurrency(variation.historicalAverage)}
                    </td>
                    <td className="px-4 py-2 text-right font-medium">
                      {formatCurrency(variation.absoluteChange)}
                    </td>
                  </>
                ) : null}
                <td className="px-4 py-2 text-right text-muted-foreground">
                  {variation.percentageChange === null
                    ? "—"
                    : `${variation.percentageChange > 0 ? "+" : ""}${variation.percentageChange.toFixed(1)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function InvestmentsTable({ data }: { data: AdminInvestmentMonthlyData[] }) {
  if (!data.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Investimentos x Resgates</CardTitle>
        <CardDescription>
          Valores marcados como investimento nos últimos 6 meses
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">&nbsp;</th>
              {data.map(item => (
                <th
                  key={item.month}
                  className="px-4 py-2 text-right font-medium"
                >
                  {item.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border/50">
              <td className="px-4 py-2 font-medium">Investido</td>
              {data.map(item => (
                <td
                  key={`${item.month}-invested`}
                  className="px-4 py-2 text-right"
                >
                  {formatCurrency(item.invested)}
                </td>
              ))}
            </tr>
            <tr className="border-t border-border/50">
              <td className="px-4 py-2 font-medium">Resgatado</td>
              {data.map(item => (
                <td
                  key={`${item.month}-rescued`}
                  className="px-4 py-2 text-right"
                >
                  {formatCurrency(item.rescued)}
                </td>
              ))}
            </tr>
            <tr className="border-t border-border/50">
              <td className="px-4 py-2 font-medium">Total</td>
              {data.map(item => (
                <td
                  key={`${item.month}-net`}
                  className="px-4 py-2 text-right font-medium"
                >
                  {formatCurrency(item.net)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function EntryTransactionsSection({
  periodLabel,
  regularTransactions,
  salaryTransactions,
}: {
  periodLabel?: string;
  regularTransactions: AdminEntryTransaction[];
  salaryTransactions: AdminEntryTransaction[];
}) {
  if (!regularTransactions.length && !salaryTransactions.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Entradas consideradas</CardTitle>
        <CardDescription>
          Transações utilizadas no cálculo do último período
          {periodLabel ? ` (${periodLabel})` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <EntryTable
          title="Créditos gerais"
          emptyMessage="Nenhum crédito encontrado no período"
          transactions={regularTransactions}
        />
        <EntryTable
          title="Salários (same holder)"
          emptyMessage="Nenhum salário encontrado no período"
          transactions={salaryTransactions}
        />
      </CardContent>
    </Card>
  );
}

function EntryTable({
  title,
  transactions,
  emptyMessage,
}: {
  title: string;
  transactions: AdminEntryTransaction[];
  emptyMessage: string;
}) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{title}</div>
      {transactions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-4 py-2">Data</th>
                <th className="px-4 py-2">Descrição</th>
                <th className="px-4 py-2">Categoria</th>
                <th className="px-4 py-2 text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map(tx => (
                <tr
                  key={tx.id}
                  className="border-t border-border/50 transition hover:bg-muted/40"
                >
                  <td className="px-4 py-2">
                    {new Date(tx.transactionDateTime).toLocaleDateString(
                      "pt-BR"
                    )}
                  </td>
                  <td className="px-4 py-2 font-medium">
                    {tx.transactionName || "Transação"}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {tx.category ?? "—"}
                  </td>
                  <td className="px-4 py-2 text-right font-medium">
                    {formatCurrency(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-64" />
      <Skeleton className="h-64" />
      <Skeleton className="h-64" />
    </div>
  );
}
