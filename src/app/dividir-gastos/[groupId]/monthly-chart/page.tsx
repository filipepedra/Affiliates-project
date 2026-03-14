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
import { useTransactionSplitsSummary } from "@/hooks/use-transaction-splits-summary";
import { useGroup } from "@/hooks/use-group";
import type { TransactionSplitsSummaryData } from "@/lib/api";
import { formatCurrency, getLastMonthWithData } from "@/lib/utils";

function getExpenseSeries(params: {
  summary: TransactionSplitsSummaryData | null | undefined;
  kind: "group" | "user";
}) {
  const { summary, kind } = params;
  if (!summary) {
    return [];
  }

  const resultSeries =
    kind === "group" ? summary.monthlyTotals : summary.userShareMonthlyTotals;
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

  const chartData = useMemo(
    () => getExpenseSeries({ summary, kind: "group" }),
    [summary]
  );
  const userShareChartData = useMemo(
    () => getExpenseSeries({ summary, kind: "user" }),
    [summary]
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
        errorMessage:
          summaryError instanceof Error
            ? summaryError.message
            : String(summaryError),
      },
    });
  }, [groupId, summaryError]);

  const { selectedUserShare, selectedSharePercent } = getSelectedShareMetrics({
    chartData,
    userShareChartData,
    selectedMonth,
  });
  const hasChartData = chartData.some(item => item.total > 0);
  const hasLoadError = Boolean(summaryError || groupError);
  const emptyStateCopy = {
    titleText: "Nenhum gasto dividido ainda",
    bodyText: `Adicione gastos em ${group?.name || "seu grupo"} para acompanhar a evolução mensal.`,
  };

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
                overlayExpenses={userShareChartData}
                type="expenses"
                selectedMonth={selectedMonth}
                onMonthSelect={monthIndex => setSelectedMonth(monthIndex)}
                footerClassName="pb-4"
              />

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
            </>
          ) : null}
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(GroupMonthlyChartPage);
