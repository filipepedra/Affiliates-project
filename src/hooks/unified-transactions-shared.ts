import {
  UseQueryResult,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { format, startOfMonth, subMonths } from "date-fns";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";
import type { UnifiedTransactionsListPageData } from "@/lib/api";

export interface UnifiedTransactionData {
  monthlyTotals: Array<{ month: string; total: number; label: string }>;
  categoriesByMonth: Array<{
    month: string;
    label: string;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

export const EMPTY_UNIFIED_TRANSACTIONS_SUMMARY: UnifiedTransactionData = {
  monthlyTotals: [],
  categoriesByMonth: [],
  overallCategories: [],
  totalTransactions: 0,
};

interface UnifiedTransactionsQueryOptions {
  queryKey: unknown[];
  fetcher: () => Promise<UnifiedTransactionData>;
  enabled?: boolean;
  placeholderData?: UnifiedTransactionData;
}

export interface QueryControlOptions {
  enabled?: boolean;
}

export function useUnifiedTransactionsQuery({
  queryKey,
  fetcher,
  enabled = true,
  placeholderData,
}: UnifiedTransactionsQueryOptions) {
  return useQuery<UnifiedTransactionData, Error>({
    queryKey,
    queryFn: fetcher,
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: 2,
    placeholderData,
  });
}

export interface StatementTransactionsPageParam {
  cursor?: string;
  knownTotalTransactions?: number;
}

interface StatementTransactionsFactoryParams {
  buildQueryKey: (params: {
    cardIdsKey: string;
    userId?: string;
    limit: number;
  }) => unknown[];
  fetcher: (params: {
    cardIds: string[];
    userId?: string;
    limit: number;
    cursor?: string;
    knownTotalTransactions?: number;
  }) => Promise<UnifiedTransactionsListPageData>;
  getEnabled?: (params: { cardIds: string[]; userId?: string }) => boolean;
}

export interface CreditCardStatementTransactionsHookResult {
  transactions: UnifiedTransactionsListPageData["transactions"];
  hasMore: boolean;
  fetchNextPage: () => Promise<unknown>;
  isLoadingTransactions: boolean;
  isFetchedTransactions: boolean;
  isFetchingNextPage: boolean;
  errorTransactions: Error | null;
}

export function createStatementTransactionsHook({
  buildQueryKey,
  fetcher,
  getEnabled,
}: StatementTransactionsFactoryParams) {
  return function useStatementTransactions(
    cardIds: string[],
    userId?: string,
    options?: {
      enabled?: boolean;
      limit?: number;
    }
  ): CreditCardStatementTransactionsHookResult {
    const selectedCardIds = [...new Set(cardIds)].filter(Boolean);
    const limit = options?.limit ?? 20;
    const enabled =
      (options?.enabled ?? true) &&
      (getEnabled
        ? getEnabled({ cardIds: selectedCardIds, userId })
        : selectedCardIds.length > 0);

    const query = useInfiniteQuery({
      queryKey: buildQueryKey({
        cardIdsKey: [...selectedCardIds].sort().join(","),
        userId,
        limit,
      }),
      queryFn: async ({ pageParam }) => {
        if (selectedCardIds.length === 0) {
          throw new Error("Cartão inválido");
        }

        const resolvedPageParam = (pageParam ??
          {}) as StatementTransactionsPageParam;
        return fetcher({
          cardIds: selectedCardIds,
          userId,
          limit,
          cursor: resolvedPageParam.cursor,
          knownTotalTransactions: resolvedPageParam.knownTotalTransactions,
        });
      },
      getNextPageParam: (
        lastPage
      ): StatementTransactionsPageParam | undefined =>
        lastPage.pagination.hasMore
          ? {
              cursor: lastPage.pagination.nextCursor ?? undefined,
              knownTotalTransactions:
                typeof lastPage.totalTransactions === "number"
                  ? lastPage.totalTransactions
                  : undefined,
            }
          : undefined,
      enabled,
      staleTime: 5 * 60 * 1000,
      retry: 2,
      initialPageParam: {} as StatementTransactionsPageParam,
    });

    return {
      transactions:
        query.data?.pages.flatMap(
          (page: UnifiedTransactionsListPageData) => page.transactions
        ) ?? [],
      hasMore: query.hasNextPage ?? false,
      fetchNextPage: query.fetchNextPage,
      isLoadingTransactions: query.isLoading,
      isFetchedTransactions: query.isFetched,
      isFetchingNextPage: query.isFetchingNextPage,
      errorTransactions: query.error ?? null,
    };
  };
}

type CreditDebitType = "DEBITO" | "CREDITO";

interface UnifiedTransactionsFactoryParams {
  buildQueryKey: (params: {
    creditDebitType: CreditDebitType;
    userId?: string;
  }) => unknown[];
  fetcher: (params: {
    creditDebitType: CreditDebitType;
    userId?: string;
  }) => Promise<UnifiedTransactionData>;
  getEnabled?: (params: {
    creditDebitType: CreditDebitType;
    userId?: string;
  }) => boolean;
  getPlaceholderData?: (params: {
    creditDebitType: CreditDebitType;
    userId?: string;
  }) => UnifiedTransactionData | undefined;
}

export function createUnifiedTransactionsHooks({
  buildQueryKey,
  fetcher,
  getEnabled,
  getPlaceholderData,
}: UnifiedTransactionsFactoryParams) {
  function useUnifiedTransactions(
    type: "expenses" | "income",
    userIdOrOptions?: string | QueryControlOptions,
    maybeOptions?: QueryControlOptions
  ) {
    const creditDebitType: CreditDebitType =
      type === "expenses" ? "DEBITO" : "CREDITO";
    const userId =
      typeof userIdOrOptions === "string" ? userIdOrOptions : undefined;
    const options =
      typeof userIdOrOptions === "string" ? maybeOptions : userIdOrOptions;

    const params = { creditDebitType, userId } as const;

    return useUnifiedTransactionsQuery({
      queryKey: buildQueryKey(params),
      fetcher: () => fetcher(params),
      enabled:
        (getEnabled ? getEnabled(params) : true) && (options?.enabled ?? true),
      placeholderData: getPlaceholderData?.(params),
    });
  }

  function useUnifiedTransactionsForMonth(
    type: "expenses" | "income",
    monthIndex: number,
    userIdOrOptions?: string | QueryControlOptions,
    maybeOptions?: QueryControlOptions
  ) {
    const { data, ...rest } = useUnifiedTransactions(
      type,
      userIdOrOptions,
      maybeOptions
    );
    const { categoriesWithPercentages, monthlyTotal } =
      getMonthlyCategoryPercentages(data, monthIndex);

    return {
      ...rest,
      data: categoriesWithPercentages,
      monthlyTotal,
    };
  }

  return { useUnifiedTransactions, useUnifiedTransactionsForMonth } as const;
}

interface CategoryTransactionsFactoryParams<TTransaction> {
  useAggregatedHook: (
    type: "expenses" | "income",
    userIdOrOptions?: string | QueryControlOptions,
    maybeOptions?: QueryControlOptions
  ) => UseQueryResult<UnifiedTransactionData, Error>;
  buildQueryKey: (params: {
    creditDebitType: CreditDebitType;
    categoryName: string | null;
    userId?: string;
  }) => unknown[];
  fetcher: (params: {
    creditDebitType: CreditDebitType;
    categoryName: string;
    userId?: string;
  }) => Promise<TTransaction[]>;
  getEnabled?: (params: {
    creditDebitType: CreditDebitType;
    categoryName: string | null;
    userId?: string;
  }) => boolean;
  getTransactionDate: (transaction: TTransaction) => Date | string | null;
  getMonthStartDay?: () => number; // Function to get monthStartDay (defaults to 1)
}

export function createCategoryTransactionsHook<TTransaction>({
  useAggregatedHook,
  buildQueryKey,
  fetcher,
  getEnabled,
  getTransactionDate,
  getMonthStartDay,
}: CategoryTransactionsFactoryParams<TTransaction>) {
  return function useCategoryTransactions(
    type: "expenses" | "income",
    monthIndex: number,
    categoryName: string | null,
    userIdOrOptions?: string | QueryControlOptions,
    maybeOptions?: QueryControlOptions
  ) {
    const creditDebitType: CreditDebitType =
      type === "expenses" ? "DEBITO" : "CREDITO";
    const userId =
      typeof userIdOrOptions === "string" ? userIdOrOptions : undefined;
    const options =
      typeof userIdOrOptions === "string" ? maybeOptions : userIdOrOptions;

    const aggregatedQuery = useAggregatedHook(type, userId, options);

    const enabled =
      (getEnabled?.({ creditDebitType, categoryName, userId }) ??
        (!!categoryName && (userId === undefined || !!userId))) &&
      (options?.enabled ?? true);

    const transactionsQuery = useQuery<TTransaction[], Error>({
      queryKey: buildQueryKey({
        creditDebitType,
        categoryName,
        userId,
      }),
      queryFn: async () => {
        if (!categoryName) {
          return [];
        }

        if (userId === undefined || userId) {
          return fetcher({
            creditDebitType,
            categoryName,
            ...(userId ? { userId } : {}),
          });
        }

        return [];
      },
      enabled,
      staleTime: 5 * 60 * 1000,
      retry: 2,
    });

    const monthlyData = buildCategoryMonthlyData(
      aggregatedQuery.data,
      categoryName
    );
    const monthlyAverage = calculateMonthlyAverage(monthlyData);
    const monthTotal = getCategoryMonthTotal(
      aggregatedQuery.data,
      categoryName,
      monthIndex
    );

    // Use custom periods if getMonthStartDay is provided, otherwise fall back to calendar months
    // getMonthStartDay is a function that can use hooks, so we call it here inside the hook
    const monthStartDay = getMonthStartDay ? getMonthStartDay() : 1;
    const periods = getCustomMonthPeriods(6, monthStartDay);
    const period = periods[monthIndex];

    const transactionsForMonth = period
      ? filterTransactionsByCustomPeriod(
          transactionsQuery.data,
          period.start,
          period.end,
          getTransactionDate
        )
      : filterTransactionsByMonth(
          transactionsQuery.data,
          monthIndex,
          getTransactionDate
        );

    return {
      transactions: transactionsForMonth,
      isLoading: transactionsQuery.isLoading,
      error: transactionsQuery.error ?? null,
      monthlyAverage,
      monthTotal,
      monthlyData,
    };
  };
}

export function getMonthlyCategoryPercentages(
  data: UnifiedTransactionData | undefined,
  monthIndex: number
) {
  const monthData = data?.categoriesByMonth[monthIndex];
  const monthlyTotal = data?.monthlyTotals[monthIndex]?.total || 0;

  const categoriesWithPercentages =
    monthData?.categories.map(category => ({
      ...category,
      percentage:
        monthlyTotal > 0
          ? Math.round((category.value / monthlyTotal) * 100)
          : 0,
    })) || [];

  return { categoriesWithPercentages, monthlyTotal };
}

export function buildCategoryMonthlyData(
  aggregatedData: UnifiedTransactionData | undefined,
  categoryName: string | null
) {
  if (!categoryName || !aggregatedData) {
    return [] as Array<{ date: string; total: number; label: string }>;
  }

  return aggregatedData.categoriesByMonth.map(monthData => {
    const categoryData = monthData.categories.find(
      c => c.name === categoryName
    );
    return {
      date: monthData.month,
      label: monthData.label,
      total: categoryData?.value || 0,
    };
  });
}

export function calculateMonthlyAverage(monthlyData: Array<{ total: number }>) {
  if (monthlyData.length <= 1) {
    return 0;
  }

  const previousMonths = monthlyData.slice(0, -1);
  if (previousMonths.length === 0) {
    return 0;
  }

  return (
    previousMonths.reduce((sum, value) => sum + value.total, 0) /
    previousMonths.length
  );
}

export function getCategoryMonthTotal(
  aggregatedData: UnifiedTransactionData | undefined,
  categoryName: string | null,
  monthIndex: number
) {
  if (!categoryName || !aggregatedData || monthIndex < 0) {
    return 0;
  }

  const monthData = aggregatedData.categoriesByMonth[monthIndex];
  if (!monthData) {
    return 0;
  }

  const categoryData = monthData.categories.find(c => c.name === categoryName);

  return categoryData?.value || 0;
}

export function getMonthYearForIndex(monthIndex: number) {
  const today = new Date();
  const targetMonth = subMonths(today, 5 - monthIndex);
  return format(startOfMonth(targetMonth), "yyyy-MM");
}

export function filterTransactionsByMonth<T>(
  transactions: T[] | undefined,
  monthIndex: number,
  getDate: (transaction: T) => Date | string | null
) {
  if (!transactions?.length) {
    return [] as T[];
  }

  const monthYear = getMonthYearForIndex(monthIndex);

  return transactions.filter(transaction => {
    const dateOrString = getDate(transaction);
    if (!dateOrString) {
      return false;
    }

    const date =
      typeof dateOrString === "string" ? new Date(dateOrString) : dateOrString;

    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return false;
    }

    return format(date, "yyyy-MM") === monthYear;
  });
}

/**
 * Filter transactions by a custom month period (start and end dates)
 */
export function filterTransactionsByCustomPeriod<T>(
  transactions: T[] | undefined,
  periodStart: Date,
  periodEnd: Date,
  getDate: (transaction: T) => Date | string | null
) {
  if (!transactions?.length) {
    return [] as T[];
  }

  return transactions.filter(transaction => {
    const dateOrString = getDate(transaction);
    if (!dateOrString) {
      return false;
    }

    const date =
      typeof dateOrString === "string" ? new Date(dateOrString) : dateOrString;

    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return false;
    }

    return date >= periodStart && date <= periodEnd;
  });
}
