"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { BarChart3 } from "lucide-react";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { TitleHeader } from "@/components/title-header";
import { MonthlyAnalysis } from "@/components/monthly-analysis";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTransactionSplitsSummary } from "@/hooks/use-transaction-splits-summary";
import { useGroup } from "@/hooks/use-group";
import type { TransactionSplitsSummaryData } from "@/lib/api";
import { formatCurrency, getLastMonthWithData } from "@/lib/utils";

type SplitChartView = "expenses" | "gains" | "result";

const SPLIT_CHART_VIEW_LABELS: Record<SplitChartView, string> = {
  expenses: "Gastos",
  gains: "Receitas",
  result: "Saldo",
};

const SPLIT_CHART_VIEW_ORDER: SplitChartView[] = ["expenses", "gains", "result"];

function getSeriesByView(params: {
  summary: TransactionSplitsSummaryData | null | undefined;
  view: SplitChartView;
  kind: "group" | "user";
}) {
  const { summary, view, kind } = params;
  if (!summary) {
    return [];
  }

  const resultSeries =
    kind === "group" ? summary.monthlyTotals : summary.userShareMonthlyTotals;

  if (view === "result") {
    const expenseSource =
      kind === "group"
        ? summary.monthlyExpenseTotals
        : summary.userShareMonthlyExpenseTotals;
    const gainSource =
      kind === "group" ? summary.monthlyGainTotals : summary.userShareMonthlyGainTotals;

    if (
      expenseSource &&
      expenseSource.length > 0 &&
      gainSource &&
      gainSource.length > 0
    ) {
      const expenseByMonth = new Map(
        expenseSource.map(item => [item.month, item.total])
      );
      const gainByMonth = new Map(gainSource.map(item => [item.month, item.total]));

      return resultSeries.map(item => ({
        date: item.month,
        label: item.label,
        total: (gainByMonth.get(item.month) || 0) - (expenseByMonth.get(item.month) || 0),
      }));
    }

    return resultSeries.map(item => ({
      date: item.month,
      label: item.label,
      total: item.total,
    }));
  }

  if (view === "expenses") {
    const source =
      kind === "group"
        ? summary.monthlyExpenseTotals
        : summary.userShareMonthlyExpenseTotals;

    if (source && source.length > 0) {
      return source.map(item => ({
        date: item.month,
        label: item.label,
        total: item.total,
      }));
    }

    return resultSeries.map(item => ({
      date: item.month,
      label: item.label,
      total: Math.max(item.total, 0),
    }));
  }

  const source =
    kind === "group" ? summary.monthlyGainTotals : summary.userShareMonthlyGainTotals;

  if (source && source.length > 0) {
    return source.map(item => ({
      date: item.month,
      label: item.label,
      total: item.total,
    }));
  }

  return resultSeries.map(item => ({
    date: item.month,
    label: item.label,
    total: Math.abs(Math.min(item.total, 0)),
  }));
}

function getEmptyStateCopy(params: { view: SplitChartView; groupName?: string }) {
  const { view, groupName } = params;
  const groupLabel = groupName || "seu grupo";

  if (view === "gains") {
    return {
      titleText: "Nenhuma receita dividida ainda",
      bodyText: `Adicione receitas em ${groupLabel} para acompanhar a evolução mensal.`,
    };
  }

  if (view === "result") {
    return {
      titleText: "Nenhum saldo disponível ainda",
      bodyText: `Adicione gastos e receitas em ${groupLabel} para acompanhar o saldo mensal.`,
    };
  }

  return {
    titleText: "Nenhum gasto dividido ainda",
    bodyText: `Adicione gastos em ${groupLabel} para acompanhar a evolução mensal.`,
  };
}

function getSelectedShareMetrics(params: {
  chartData: Array<{ date: string; total: number }>;
  userShareChartData: Array<{ date: string; total: number }>;
  selectedMonth: number;
}) {
  const { chartData, userShareChartData, selectedMonth } = params;
  const selectedMonthKey = chartData[selectedMonth]?.date;
  const selectedTotal = chartData[selectedMonth]?.total ?? 0;
  const selectedUserShare =
    userShareChartData.find(item => item.date === selectedMonthKey)?.total ?? 0;
  const selectedSharePercent =
    selectedTotal > 0
      ? Math.round((selectedUserShare / selectedTotal) * 100)
      : 0;

  return {
    selectedTotal,
    selectedUserShare,
    selectedSharePercent,
  };
}

function GroupMonthlyChartPage() {
  const params = useParams();
  const router = useRouter();
  const groupId = Array.isArray(params?.groupId)
    ? params.groupId[0]
    : params?.groupId;

  const {
    summary,
    isLoading: isLoadingSummary,
    error: summaryError,
    refetch: refetchSummary,
  } = useTransactionSplitsSummary(groupId);
  const {
    group,
    isLoading: isLoadingGroup,
    error: groupError,
    refetch: refetchGroup,
  } = useGroup(groupId);
  const [selectedView, setSelectedView] = useState<SplitChartView>("expenses");

  const chartData = useMemo(
    () => getSeriesByView({ summary, view: selectedView, kind: "group" }),
    [selectedView, summary]
  );
  const userShareChartData = useMemo(
    () => getSeriesByView({ summary, view: selectedView, kind: "user" }),
    [selectedView, summary]
  );

  const initialMonthIndex = chartData.length
    ? getLastMonthWithData(chartData)
    : 0;
  const [selectedMonth, setSelectedMonth] = useState(initialMonthIndex);

  useEffect(() => {
    setSelectedMonth(initialMonthIndex);
  }, [initialMonthIndex]);

  useEffect(() => {
    if (!summaryError) {
      return;
    }

    Sentry.captureMessage("Expense splitting chart: failed to load summary", {
      level: "error",
      extra: {
        groupId,
        selectedView,
        errorMessage:
          summaryError instanceof Error
            ? summaryError.message
            : String(summaryError),
      },
    });
  }, [groupId, selectedView, summaryError]);

  const { selectedUserShare, selectedSharePercent } = getSelectedShareMetrics({
    chartData,
    userShareChartData,
    selectedMonth,
  });
  const hasChartData =
    selectedView === "result"
      ? chartData.some(item => item.total !== 0)
      : chartData.some(item => item.total > 0);
  const hasLoadError = Boolean(summaryError || groupError);
  const shouldShowUserShareCard = selectedView !== "result";
  const emptyStateCopy = getEmptyStateCopy({
    view: selectedView,
    groupName: group?.name,
  });

  return (
    <Layout>
      <div className="mx-auto flex w-full max-w-xl flex-col pb-16 md:pb-24">
        <div className="mb-12 flex items-center justify-between">
          <TitleHeader
            titleText="Gráfico mensal"
            backButtonFunction={() => {
              if (groupId) {
                router.push(`/dividir-gastos/${groupId}/gastos`);
                return;
              }
              router.push("/dividir-gastos");
            }}
          />
        </div>

        <div className="flex flex-col gap-6">
          <Tabs
            value={selectedView}
            onValueChange={newValue => {
              if (SPLIT_CHART_VIEW_ORDER.includes(newValue as SplitChartView)) {
                setSelectedView(newValue as SplitChartView);
              } else {
                console.warn(
                  "[GroupMonthlyChartPage] Invalid split chart view",
                  newValue
                );
              }
            }}
            className="mb-2 w-full"
            aria-label="Filtro de visualização do gráfico mensal"
          >
            <TabsList className="w-full">
              {SPLIT_CHART_VIEW_ORDER.map(view => (
                <TabsTrigger
                  key={view}
                  value={view}
                  className="flex-1 text-xs sm:text-sm"
                >
                  {SPLIT_CHART_VIEW_LABELS[view]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {isLoadingSummary || isLoadingGroup ? (
            <div className="space-y-6">
              <Skeleton className="h-[280px] w-full rounded-3xl" />
              <Skeleton className="h-24 w-full rounded-3xl" />
            </div>
          ) : null}

          {hasLoadError && !isLoadingSummary && !isLoadingGroup ? (
            <EmptyState
              icon={<BarChart3 className="h-6 w-6 text-muted-foreground" />}
              titleText="Não foi possível carregar o gráfico"
              bodyText="Tente novamente em alguns instantes."
              ctaText="Tentar novamente"
              ctaFunction={() => {
                refetchSummary();
                refetchGroup();
              }}
            />
          ) : null}

          {!isLoadingSummary &&
          !isLoadingGroup &&
          !hasLoadError &&
          !hasChartData ? (
            <EmptyState
              icon={<BarChart3 className="h-6 w-6 text-muted-foreground" />}
              titleText={emptyStateCopy.titleText}
              bodyText={emptyStateCopy.bodyText}
            />
          ) : null}

          {!isLoadingSummary &&
          !isLoadingGroup &&
          !hasLoadError &&
          hasChartData ? (
            <>
              <MonthlyAnalysis
                expenses={chartData}
                overlayExpenses={
                  shouldShowUserShareCard ? userShareChartData : undefined
                }
                type={selectedView}
                selectedMonth={selectedMonth}
                onMonthSelect={monthIndex => setSelectedMonth(monthIndex)}
                footerClassName="pb-4"
              />

              {shouldShowUserShareCard ? (
                <Card className="rounded-[20px] border-border bg-white shadow-none">
                  <CardContent className="flex items-center justify-between gap-5 px-6 py-[1.375rem]">
                    <div className="flex flex-col justify-center text-left">
                      <p className="text-base font-semibold tracking-[-0.02em] text-foreground">
                        Sua parte
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground leading-none">
                        {selectedSharePercent}% do total
                      </p>
                    </div>
                    <p className="self-center text-[1.4rem] font-semibold leading-none tracking-[-0.03em] text-primary">
                      {formatCurrency(selectedUserShare)}
                    </p>
                  </CardContent>
                </Card>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(GroupMonthlyChartPage);
