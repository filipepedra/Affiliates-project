"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MonthlyAnalysis } from "@/components/monthly-analysis";
import { CategoryTransactionList } from "@/components/category-transaction-list";
import { CategoryList } from "@/components/category-list";
import { CategoryIcon } from "@/components/category-icon";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useCreditCardStatementTransactions,
  useUnifiedTransactions,
  useUnifiedTransactionsForMonth,
} from "@/hooks/use-unified-transactions";
import { useAccountTransactions } from "@/hooks/use-account-transactions";
import { useAccounts } from "@/hooks/use-accounts";
import { useCreditCards } from "@/hooks/use-credit-cards";
import {
  useCategoryTransactions,
  type CategoryTransaction,
} from "@/hooks/use-category-transactions";
import type { QueryControlOptions } from "@/hooks/unified-transactions-shared";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import { BankLogo } from "@/components/bank-logo";
import { useInitialMonth } from "@/hooks/use-initial-month";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Button } from "@/components/ui/button";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import {
  addCategoryPercentages,
  normalizeCategoryCollection,
} from "@/lib/categories/category-summary";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import { getCategoryColors } from "@/lib/categories/category-style";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";
import { useUserSplits } from "@/hooks/use-user-splits";
import {
  SplitModeContext,
  SplitModeContextValue,
} from "@/components/finances/SplitModeContext";
import { AccountTransactionsList } from "@/components/finances/account-transactions-list";
import {
  adjustMonthlyTotalsForSplits,
  adjustCategoryMonthlyTotalsForSplits,
  adjustCategoryTotalsForSplits,
  filterSplitsForMonth,
} from "@/lib/split-view-utils";
import { calculateMonthlyAverage } from "@/hooks/unified-transactions-shared";
import { ManualTransactionDrawer } from "@/components/manual-transaction-drawer";
import { cn, formatCurrency } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type UseAccountsHook = () => ReturnType<typeof useAccounts>;
type UseCreditCardsHook = () => ReturnType<typeof useCreditCards>;
type UseUnifiedTransactionsHook = (
  type: Parameters<typeof useUnifiedTransactions>[0],
  options?: QueryControlOptions
) => ReturnType<typeof useUnifiedTransactions>;
type UseUnifiedTransactionsForMonthHook = (
  type: Parameters<typeof useUnifiedTransactionsForMonth>[0],
  monthIndex: Parameters<typeof useUnifiedTransactionsForMonth>[1],
  options?: QueryControlOptions
) => ReturnType<typeof useUnifiedTransactionsForMonth>;
type UseAccountTransactionsHook = (
  accountIds: Parameters<typeof useAccountTransactions>[0],
  options?: Parameters<typeof useAccountTransactions>[1]
) => ReturnType<typeof useAccountTransactions>;
type UseCreditCardStatementTransactionsHook = (
  cardIds: string[],
  options?: {
    enabled?: boolean;
    limit?: number;
  }
) => ReturnType<typeof useCreditCardStatementTransactions>;
type UseCategoryTransactionsHook = (
  type: Parameters<typeof useCategoryTransactions>[0],
  monthIndex: Parameters<typeof useCategoryTransactions>[1],
  categoryName: Parameters<typeof useCategoryTransactions>[2],
  options?: QueryControlOptions
) => ReturnType<typeof useCategoryTransactions>;
type UseUserSplitsHook = (
  months?: number,
  options?: QueryControlOptions
) => ReturnType<typeof useUserSplits>;
type UseInitialMonthHook = (
  view: "expenses" | "income" | "result",
  chartData: Parameters<typeof useInitialMonth>[0],
  defaultMonth?: Parameters<typeof useInitialMonth>[1]
) => ReturnType<typeof useInitialMonth>;

type ChartDataItem = {
  date: string;
  label: string;
  total: number;
};

export type FinancesViewKey =
  | "financas"
  | "cartoes"
  | "contas"
  | "receitas"
  | "resultado";

export type AnalysisFinancesViewKey = "financas" | "receitas" | "resultado";

type FinancesViewVariant = "admin" | "analysis" | "credit-cards" | "accounts";

function resolveInitialView(
  initialView: FinancesViewKey,
  variant: FinancesViewVariant
): FinancesViewKey {
  if (variant === "analysis") {
    return ["financas", "receitas", "resultado"].includes(initialView)
      ? initialView
      : "financas";
  }

  if (variant === "credit-cards") {
    return "cartoes";
  }

  if (variant === "accounts") {
    return "contas";
  }

  return initialView;
}

function buildSplitTransactionsByCategory(
  splits: ReturnType<typeof useUserSplits>["splits"],
  creditDebitType: "DEBITO" | "CREDITO"
) {
  const result = new Map<string, CategoryTransaction[]>();

  for (const split of splits) {
    // Synthetic drilldown rows are only needed for shares paid by someone else.
    // When the current user is the payer, the raw category query already returns
    // the unified transaction row and adding another split-derived row would duplicate it.
    if (split.paidByCurrentUser) {
      continue;
    }

    const category = normalizeCategoryForDisplay(
      split.category || UNCATEGORIZED_LABEL
    );
    const dateTime = split.transactionDateTime || split.transactionDate;

    if (!dateTime) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[FinancesView] Split missing transaction date, excluding from drilldown",
          {
            splitId: split.id,
            transactionId: split.unifiedTransactionId,
          }
        );
      }
      continue;
    }

    const amountCents = split.userShareAmountCents;

    if (!Number.isFinite(amountCents)) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[FinancesView] Split missing/invalid amount, excluding from drilldown",
          {
            splitId: split.id,
            transactionId: split.unifiedTransactionId,
          }
        );
      }
      continue;
    }

    const transaction: CategoryTransaction = {
      id: split.unifiedTransactionId,
      transactionName: split.transactionName,
      amount: amountCents / 100,
      dateTime,
      transactionDateTime: split.transactionDateTime ?? null,
      category,
      creditDebitType,
      sourceType: undefined,
      isManual: undefined,
      manualTransactionId: undefined,
    };

    const existing = result.get(category);
    if (existing) {
      existing.push(transaction);
    } else {
      result.set(category, [transaction]);
    }
  }

  return result;
}

export interface FinancesViewHooks {
  useAccounts: UseAccountsHook;
  useCreditCards: UseCreditCardsHook;
  useUnifiedTransactions: UseUnifiedTransactionsHook;
  useUnifiedTransactionsForMonth: UseUnifiedTransactionsForMonthHook;
  useAccountTransactions: UseAccountTransactionsHook;
  useCreditCardStatementTransactions: UseCreditCardStatementTransactionsHook;
  useCategoryTransactions: UseCategoryTransactionsHook;
  useUserSplits: UseUserSplitsHook;
  useInitialMonth: UseInitialMonthHook;
}

const useDefaultInitialMonth: UseInitialMonthHook = (
  _view,
  chartData,
  defaultMonth
) => useInitialMonth(chartData, defaultMonth);

const defaultHooks: FinancesViewHooks = {
  useAccounts,
  useCreditCards,
  useUnifiedTransactions,
  useUnifiedTransactionsForMonth,
  useAccountTransactions,
  useCreditCardStatementTransactions,
  useCategoryTransactions,
  useUserSplits,
  useInitialMonth: useDefaultInitialMonth,
};

interface FinancesViewProps {
  hooks?: Partial<FinancesViewHooks>;
  monthStartDay?: number;
  accountSelectionScopeKey?: string;
  initialView?: FinancesViewKey;
  variant?: FinancesViewVariant;
  showManualTransactionCta?: boolean;
}

export function FinancesView({
  hooks,
  monthStartDay,
  accountSelectionScopeKey,
  initialView = "financas",
  variant = "admin",
  showManualTransactionCta = true,
}: FinancesViewProps) {
  const {
    useAccounts: useAccountsHook,
    useCreditCards: useCreditCardsHook,
    useUnifiedTransactions: useUnifiedTransactionsHook,
    useUnifiedTransactionsForMonth: useUnifiedTransactionsForMonthHook,
    useAccountTransactions: useAccountTransactionsHook,
    useCreditCardStatementTransactions: useCreditCardStatementTransactionsHook,
    useCategoryTransactions: useCategoryTransactionsHook,
    useUserSplits: useUserSplitsHook,
    useInitialMonth: useInitialMonthHook,
  } = {
    ...defaultHooks,
    ...hooks,
  } satisfies FinancesViewHooks;

  const {
    accounts,
    isLoadingAccounts = false,
    errorAccounts = null,
  } = useAccountsHook();
  const { creditCards, isLoadingCreditCards = false } = useCreditCardsHook();
  const { user } = useCurrentUser();
  const effectiveMonthStartDay = monthStartDay ?? user?.monthStartDay ?? 1;
  const resolvedInitialView = resolveInitialView(initialView, variant);
  const shouldLoadAnalysisData = variant === "admin" || variant === "analysis";

  const [currentView, setCurrentView] =
    useState<FinancesViewKey>(resolvedInitialView);

  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<
    string | null
  >(null);
  const [selectedIncomeCategory, setSelectedIncomeCategory] = useState<
    string | null
  >(null);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [isManualTransactionDrawerOpen, setIsManualTransactionDrawerOpen] =
    useState(false);

  const allAccountIds = useMemo(
    () => accounts.map(account => account.id),
    [accounts]
  );
  const selectedAccountsResetKey = useMemo(
    () =>
      `${accountSelectionScopeKey ?? "default"}:${[...allAccountIds]
        .sort()
        .join(",")}`,
    [accountSelectionScopeKey, allAccountIds]
  );
  const previousSelectedAccountsResetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setSelectedAccountIds(currentSelectedAccountIds => {
      const previousResetKey = previousSelectedAccountsResetKeyRef.current;
      previousSelectedAccountsResetKeyRef.current = selectedAccountsResetKey;

      if (
        previousResetKey === null ||
        previousResetKey !== selectedAccountsResetKey ||
        currentSelectedAccountIds.length === 0
      ) {
        return allAccountIds;
      }

      return currentSelectedAccountIds;
    });
  }, [allAccountIds, selectedAccountsResetKey]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const getNavigationType = () => {
      if (typeof window.performance?.getEntriesByType !== "function") {
        return null;
      }

      const [entry] = window.performance.getEntriesByType(
        "navigation"
      ) as PerformanceNavigationTiming[];

      return entry?.type ?? null;
    };

    const resetSelectionToAllAccounts = () => {
      setSelectedAccountIds(allAccountIds);
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || getNavigationType() === "reload") {
        resetSelectionToAllAccounts();
      }
    };

    if (getNavigationType() === "reload") {
      resetSelectionToAllAccounts();
    }

    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [allAccountIds]);

  const effectiveSelectedAccountIds = useMemo(
    () => (selectedAccountIds.length > 0 ? selectedAccountIds : allAccountIds),
    [allAccountIds, selectedAccountIds]
  );
  const selectedAccountIdsSet = useMemo(
    () => new Set(effectiveSelectedAccountIds),
    [effectiveSelectedAccountIds]
  );
  const selectedAccounts = useMemo(
    () => accounts.filter(account => selectedAccountIdsSet.has(account.id)),
    [accounts, selectedAccountIdsSet]
  );
  const totalSelectedAccountBalance = useMemo(
    () =>
      selectedAccounts.reduce((acc, account) => acc + account.balance.total, 0),
    [selectedAccounts]
  );

  const {
    transactions: accountTransactions,
    hasMore: hasMoreAccountTransactions,
    isLoading: isLoadingAccountTransactions,
    isFetchingNextPage: isFetchingNextAccountTransactionsPage,
    error: accountTransactionsError,
    fetchNextPage: fetchNextAccountTransactionsPage,
  } = useAccountTransactionsHook(effectiveSelectedAccountIds, {
    enabled: currentView === "contas" && effectiveSelectedAccountIds.length > 0,
    limit: 20,
  });

  const {
    splits,
    splitsByTransactionId,
    isLoading: isSplitsLoading,
    isError: isSplitsError,
  } = useUserSplitsHook(undefined, { enabled: shouldLoadAnalysisData });

  const areSplitsReady = !isSplitsLoading && !isSplitsError;
  const effectiveSplits = useMemo(
    () => (areSplitsReady ? splits : []),
    [areSplitsReady, splits]
  );
  const effectiveSplitsByTransactionId = useMemo(
    () => (areSplitsReady ? splitsByTransactionId : {}),
    [areSplitsReady, splitsByTransactionId]
  );
  const expenseSplits = useMemo(
    () => effectiveSplits.filter(split => split.creditDebitType === "DEBITO"),
    [effectiveSplits]
  );

  const {
    data: expenseData,
    isLoading: isExpenseLoading,
    isError: isExpenseError,
  } = useUnifiedTransactionsHook("expenses", {
    enabled: shouldLoadAnalysisData,
  });
  const {
    data: incomeData,
    isLoading: isIncomeLoading,
    isError: isIncomeError,
  } = useUnifiedTransactionsHook("income", {
    enabled: shouldLoadAnalysisData,
  });

  // Calculate raw chart data for expenses (before split adjustments)
  const rawExpenseChartData = useMemo<ChartDataItem[]>(
    () =>
      expenseData?.monthlyTotals.map(item => ({
        date: item.month,
        total: item.total,
        label: item.label,
      })) || [],
    [expenseData]
  );

  const monthPeriods = useMemo(
    () => getCustomMonthPeriods(6, effectiveMonthStartDay),
    [effectiveMonthStartDay]
  );

  // Apply split adjustments to expense chart data
  const expenseChartData = useMemo<ChartDataItem[]>(
    () =>
      adjustMonthlyTotalsForSplits(
        rawExpenseChartData,
        effectiveSplits,
        "expenses",
        monthPeriods
      ),
    [rawExpenseChartData, effectiveSplits, monthPeriods]
  );

  const rawIncomeChartData = useMemo<ChartDataItem[]>(
    () =>
      incomeData?.monthlyTotals.map(item => ({
        date: item.month,
        total: item.total,
        label: item.label,
      })) || [],
    [incomeData]
  );

  const incomeChartData = useMemo<ChartDataItem[]>(
    () =>
      adjustMonthlyTotalsForSplits(
        rawIncomeChartData,
        effectiveSplits,
        "income",
        monthPeriods
      ),
    [rawIncomeChartData, effectiveSplits, monthPeriods]
  );

  const [validatedExpenseMonth, setSelectedExpenseMonth] = useInitialMonthHook(
    "expenses",
    expenseChartData,
    5
  );
  const [validatedIncomeMonth, setSelectedIncomeMonth] = useInitialMonthHook(
    "income",
    incomeChartData,
    5
  );

  // Use 0 as fallback when data is empty to satisfy hook call requirements
  // The hooks will handle empty data gracefully with optional chaining
  const expenseMonthIndex = validatedExpenseMonth ?? 0;
  const incomeMonthIndex = validatedIncomeMonth ?? 0;

  const { data: rawSelectedExpenseCategories } =
    useUnifiedTransactionsForMonthHook("expenses", expenseMonthIndex, {
      enabled: shouldLoadAnalysisData,
    });
  const { data: rawSelectedIncomeCategories } =
    useUnifiedTransactionsForMonthHook("income", incomeMonthIndex, {
      enabled: shouldLoadAnalysisData,
    });

  const selectedExpensePeriod = monthPeriods[expenseMonthIndex];
  const selectedIncomePeriod = monthPeriods[incomeMonthIndex];

  // Filter splits for the selected expense month
  const splitsForSelectedMonth = useMemo(() => {
    if (!selectedExpensePeriod) return [];
    return filterSplitsForMonth(
      expenseSplits,
      selectedExpensePeriod.start,
      selectedExpensePeriod.end
    );
  }, [expenseSplits, selectedExpensePeriod]);

  const incomeSplits = useMemo(
    () => effectiveSplits.filter(split => split.creditDebitType === "CREDITO"),
    [effectiveSplits]
  );

  const splitsForSelectedIncomeMonth = useMemo(() => {
    if (!selectedIncomePeriod) return [];
    return filterSplitsForMonth(
      incomeSplits,
      selectedIncomePeriod.start,
      selectedIncomePeriod.end
    );
  }, [incomeSplits, selectedIncomePeriod]);

  // Apply split adjustments to categories
  const selectedExpenseCategories = useMemo(() => {
    if (!rawSelectedExpenseCategories) return undefined;
    const splitAdjustedCategories = adjustCategoryTotalsForSplits(
      rawSelectedExpenseCategories,
      splitsForSelectedMonth,
      "expenses"
    );
    return addCategoryPercentages(
      normalizeCategoryCollection(splitAdjustedCategories)
    );
  }, [rawSelectedExpenseCategories, splitsForSelectedMonth]);

  const selectedIncomeCategories = useMemo(() => {
    if (!rawSelectedIncomeCategories) return undefined;
    const splitAdjustedCategories = adjustCategoryTotalsForSplits(
      rawSelectedIncomeCategories,
      splitsForSelectedIncomeMonth,
      "income"
    );
    return addCategoryPercentages(
      normalizeCategoryCollection(splitAdjustedCategories)
    );
  }, [rawSelectedIncomeCategories, splitsForSelectedIncomeMonth]);

  const expenseSplitTransactionsByCategory = useMemo(
    () => buildSplitTransactionsByCategory(splitsForSelectedMonth, "DEBITO"),
    [splitsForSelectedMonth]
  );

  const incomeSplitTransactionsByCategory = useMemo(
    () =>
      buildSplitTransactionsByCategory(splitsForSelectedIncomeMonth, "CREDITO"),
    [splitsForSelectedIncomeMonth]
  );

  const {
    transactions: rawExpenseCategoryTransactions,
    monthlyAverage: expenseCategoryAvg,
    monthTotal: expenseCategoryMonthTotal,
    monthlyData: expenseCategoryMonthlyData,
  } = useCategoryTransactionsHook(
    "expenses",
    expenseMonthIndex,
    selectedExpenseCategory,
    { enabled: shouldLoadAnalysisData }
  );

  const expenseCategoryTransactions = useMemo(() => {
    if (!rawExpenseCategoryTransactions) return [];

    if (!selectedExpenseCategory || !selectedExpensePeriod) {
      return rawExpenseCategoryTransactions;
    }

    const splitTransactions =
      expenseSplitTransactionsByCategory.get(selectedExpenseCategory) ?? [];

    const mergedTransactions = new Map(
      rawExpenseCategoryTransactions.map(transaction => [
        transaction.id,
        transaction,
      ])
    );

    for (const splitTransaction of splitTransactions) {
      if (!mergedTransactions.has(splitTransaction.id)) {
        mergedTransactions.set(splitTransaction.id, splitTransaction);
      }
    }

    return Array.from(mergedTransactions.values()).sort((a, b) => {
      const dateA = a.dateTime ? new Date(a.dateTime).getTime() : 0;
      const dateB = b.dateTime ? new Date(b.dateTime).getTime() : 0;
      return dateB - dateA;
    });
  }, [
    rawExpenseCategoryTransactions,
    selectedExpenseCategory,
    selectedExpensePeriod,
    expenseSplitTransactionsByCategory,
  ]);

  const {
    transactions: rawIncomeCategoryTransactions,
    monthlyAverage: incomeCategoryAvg,
    monthTotal: incomeCategoryMonthTotal,
    monthlyData: incomeCategoryMonthlyData,
  } = useCategoryTransactionsHook(
    "income",
    incomeMonthIndex,
    selectedIncomeCategory,
    { enabled: shouldLoadAnalysisData }
  );

  const incomeCategoryTransactions = useMemo(() => {
    if (!rawIncomeCategoryTransactions) return [];

    if (!selectedIncomeCategory || !selectedIncomePeriod) {
      return rawIncomeCategoryTransactions;
    }

    const splitTransactions =
      incomeSplitTransactionsByCategory.get(selectedIncomeCategory) ?? [];

    const mergedTransactions = new Map(
      rawIncomeCategoryTransactions.map(transaction => [
        transaction.id,
        transaction,
      ])
    );

    for (const splitTransaction of splitTransactions) {
      if (!mergedTransactions.has(splitTransaction.id)) {
        mergedTransactions.set(splitTransaction.id, splitTransaction);
      }
    }

    return Array.from(mergedTransactions.values()).sort((a, b) => {
      const dateA = a.dateTime ? new Date(a.dateTime).getTime() : 0;
      const dateB = b.dateTime ? new Date(b.dateTime).getTime() : 0;
      return dateB - dateA;
    });
  }, [
    rawIncomeCategoryTransactions,
    selectedIncomeCategory,
    selectedIncomePeriod,
    incomeSplitTransactionsByCategory,
  ]);

  const expenseCategoryColors = selectedExpenseCategory
    ? getCategoryColors(selectedExpenseCategory, "expenses")
    : null;
  const incomeCategoryColors = selectedIncomeCategory
    ? getCategoryColors(selectedIncomeCategory, "income")
    : null;

  const monthlyResults = useMemo<ChartDataItem[]>(() => {
    const incomeByMonthKey = new Map(
      incomeChartData.map(item => [item.date.slice(0, 7), item.total])
    );
    const expenseByMonthKey = new Map(
      expenseChartData.map(item => [item.date.slice(0, 7), item.total])
    );

    return monthPeriods.map(period => {
      const monthKey = period.start.toISOString().slice(0, 7);

      return {
        date: period.start.toISOString(),
        label: period.label,
        total:
          (incomeByMonthKey.get(monthKey) ?? 0) -
          (expenseByMonthKey.get(monthKey) ?? 0),
      };
    });
  }, [expenseChartData, incomeChartData, monthPeriods]);

  const [validatedResultMonth, setSelectedResultMonth] = useInitialMonthHook(
    "result",
    monthlyResults,
    5
  );
  const resultMonthIndex = validatedResultMonth ?? 0;

  // Calculate total expenses for the selected month
  const selectedMonthExpenseTotal = useMemo(() => {
    if (!selectedExpenseCategories || selectedExpenseCategories.length === 0) {
      return 0;
    }
    return selectedExpenseCategories.reduce(
      (sum, category) => sum + category.value,
      0
    );
  }, [selectedExpenseCategories]);

  const adjustedExpenseCategoryMonthlyData = useMemo(() => {
    if (!selectedExpenseCategory) {
      return expenseCategoryMonthlyData;
    }
    return adjustCategoryMonthlyTotalsForSplits(
      expenseCategoryMonthlyData,
      expenseSplits,
      "expenses",
      selectedExpenseCategory,
      monthPeriods
    );
  }, [
    expenseCategoryMonthlyData,
    expenseSplits,
    selectedExpenseCategory,
    monthPeriods,
  ]);

  const adjustedExpenseCategoryMonthTotal = useMemo(() => {
    if (!selectedExpenseCategory) {
      return expenseCategoryMonthTotal;
    }
    return adjustedExpenseCategoryMonthlyData[expenseMonthIndex]?.total ?? 0;
  }, [
    selectedExpenseCategory,
    expenseCategoryMonthTotal,
    adjustedExpenseCategoryMonthlyData,
    expenseMonthIndex,
  ]);

  const adjustedExpenseCategoryAverage = useMemo(() => {
    if (!selectedExpenseCategory) {
      return expenseCategoryAvg;
    }
    return calculateMonthlyAverage(adjustedExpenseCategoryMonthlyData);
  }, [
    selectedExpenseCategory,
    expenseCategoryAvg,
    adjustedExpenseCategoryMonthlyData,
  ]);

  const hasExpenseChartData = useMemo(() => {
    const data = selectedExpenseCategory
      ? adjustedExpenseCategoryMonthlyData
      : expenseChartData;

    if (!Array.isArray(data)) {
      return false;
    }

    return data.some(item => item.total > 0);
  }, [
    selectedExpenseCategory,
    adjustedExpenseCategoryMonthlyData,
    expenseChartData,
  ]);

  const adjustedIncomeCategoryMonthlyData = useMemo(() => {
    if (!selectedIncomeCategory) {
      return incomeCategoryMonthlyData;
    }
    return adjustCategoryMonthlyTotalsForSplits(
      incomeCategoryMonthlyData,
      incomeSplits,
      "income",
      selectedIncomeCategory,
      monthPeriods
    );
  }, [
    incomeCategoryMonthlyData,
    incomeSplits,
    selectedIncomeCategory,
    monthPeriods,
  ]);

  const adjustedIncomeCategoryMonthTotal = useMemo(() => {
    if (!selectedIncomeCategory) {
      return incomeCategoryMonthTotal;
    }
    return adjustedIncomeCategoryMonthlyData[incomeMonthIndex]?.total ?? 0;
  }, [
    selectedIncomeCategory,
    incomeCategoryMonthTotal,
    adjustedIncomeCategoryMonthlyData,
    incomeMonthIndex,
  ]);

  const adjustedIncomeCategoryAverage = useMemo(() => {
    if (!selectedIncomeCategory) {
      return incomeCategoryAvg;
    }
    return calculateMonthlyAverage(adjustedIncomeCategoryMonthlyData);
  }, [
    selectedIncomeCategory,
    incomeCategoryAvg,
    adjustedIncomeCategoryMonthlyData,
  ]);

  const hasIncomeChartData = useMemo(() => {
    const data = selectedIncomeCategory
      ? adjustedIncomeCategoryMonthlyData
      : incomeChartData;

    if (!Array.isArray(data)) {
      return false;
    }

    return data.some(item => item.total > 0);
  }, [
    selectedIncomeCategory,
    adjustedIncomeCategoryMonthlyData,
    incomeChartData,
  ]);

  // Calculate total income for the selected month
  const selectedMonthIncomeTotal = useMemo(() => {
    if (!selectedIncomeCategories || selectedIncomeCategories.length === 0) {
      return 0;
    }
    return selectedIncomeCategories.reduce(
      (sum, category) => sum + category.value,
      0
    );
  }, [selectedIncomeCategories]);

  const handleViewChange = (view: FinancesViewKey) => {
    setCurrentView(view);
    setSelectedExpenseCategory(null);
    setSelectedIncomeCategory(null);
    setIsManualTransactionDrawerOpen(false);
  };

  const handleExpenseCategoryClick = (categoryName: string) => {
    const normalizedCategoryName = normalizeCategoryForDisplay(categoryName);

    if (selectedExpenseCategory === normalizedCategoryName) {
      setSelectedExpenseCategory(null);
    } else {
      setSelectedExpenseCategory(normalizedCategoryName);
    }
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 100);
  };

  const handleIncomeCategoryClick = (categoryName: string) => {
    const normalizedCategoryName = normalizeCategoryForDisplay(categoryName);

    if (selectedIncomeCategory === normalizedCategoryName) {
      setSelectedIncomeCategory(null);
    } else {
      setSelectedIncomeCategory(normalizedCategoryName);
    }
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 100);
  };

  const handleAccountClick = (accountId: string) => {
    setSelectedAccountIds(currentSelectedAccountIds => {
      const currentIds =
        currentSelectedAccountIds.length > 0
          ? currentSelectedAccountIds
          : allAccountIds;
      const isCurrentlySelected = currentIds.includes(accountId);

      if (currentIds.length === allAccountIds.length) {
        return [accountId];
      }

      if (isCurrentlySelected && currentIds.length === 1) {
        return currentIds;
      }

      if (isCurrentlySelected) {
        return currentIds.filter(id => id !== accountId);
      }

      return [...currentIds, accountId];
    });
  };

  const handleLoadMoreAccountTransactions = useCallback(() => {
    if (hasMoreAccountTransactions && !isFetchingNextAccountTransactionsPage) {
      void fetchNextAccountTransactionsPage();
    }
  }, [
    fetchNextAccountTransactionsPage,
    hasMoreAccountTransactions,
    isFetchingNextAccountTransactionsPage,
  ]);

  const splitModeContextValue = useMemo<SplitModeContextValue>(
    () => ({
      splitsByTransactionId: effectiveSplitsByTransactionId,
    }),
    [effectiveSplitsByTransactionId]
  );

  const shouldShowExpenseLoadingState = isSplitsLoading || isExpenseLoading;
  const shouldShowExpenseErrorState = isSplitsError || isExpenseError;
  const shouldShowIncomeLoadingState = isSplitsLoading || isIncomeLoading;
  const shouldShowIncomeErrorState = isSplitsError || isIncomeError;
  const shouldShowResultLoadingState =
    isSplitsLoading || isExpenseLoading || isIncomeLoading;
  const shouldShowResultErrorState =
    isSplitsError || isExpenseError || isIncomeError;
  const shouldShowManualTransactionCta =
    showManualTransactionCta &&
    (currentView === "financas" ||
      currentView === "receitas" ||
      currentView === "resultado");
  const shouldRenderAdminShell = variant === "admin";
  const shouldRenderAnalysisTabs = variant === "analysis";
  const analysisTabValue: AnalysisFinancesViewKey =
    currentView === "receitas" || currentView === "resultado"
      ? currentView
      : "financas";

  return (
    <SplitModeContext.Provider value={splitModeContextValue}>
      <div className="space-y-6">
        {shouldRenderAdminShell ? (
          <div className="flex items-center justify-between">
            <Drawer>
              <DrawerTrigger asChild>
                <div className="flex cursor-pointer items-center gap-1">
                  <h1 className="text-3xl font-semibold tracking-tight">
                    {currentView === "financas"
                      ? "Gastos"
                      : currentView === "cartoes"
                        ? "Cartões"
                        : currentView === "contas"
                          ? "Contas"
                          : currentView === "receitas"
                            ? "Receitas"
                            : "Resultado"}
                  </h1>
                  <ChevronsUpDown
                    className="h-6 w-6 text-black"
                    strokeWidth={3}
                  />
                </div>
              </DrawerTrigger>
              <DrawerContent>
                <div className="flex h-full flex-col items-center justify-center space-y-6 py-8">
                  {currentView !== "financas" && (
                    <DrawerClose asChild>
                      <button
                        className="cursor-pointer text-3xl font-semibold tracking-tight transition-colors hover:text-primary"
                        onClick={() => handleViewChange("financas")}
                      >
                        Gastos
                      </button>
                    </DrawerClose>
                  )}
                  {currentView !== "receitas" && (
                    <DrawerClose asChild>
                      <button
                        className="cursor-pointer text-3xl font-semibold tracking-tight transition-colors hover:text-primary"
                        onClick={() => handleViewChange("receitas")}
                      >
                        Receitas
                      </button>
                    </DrawerClose>
                  )}
                  {currentView !== "resultado" && (
                    <DrawerClose asChild>
                      <button
                        className="cursor-pointer text-3xl font-semibold tracking-tight transition-colors hover:text-primary"
                        onClick={() => handleViewChange("resultado")}
                      >
                        Resultado
                      </button>
                    </DrawerClose>
                  )}
                  {currentView !== "cartoes" && (
                    <DrawerClose asChild>
                      <button
                        className="cursor-pointer text-3xl font-semibold tracking-tight transition-colors hover:text-primary"
                        onClick={() => handleViewChange("cartoes")}
                      >
                        Cartões
                      </button>
                    </DrawerClose>
                  )}
                  {currentView !== "contas" && (
                    <DrawerClose asChild>
                      <button
                        className="cursor-pointer text-3xl font-semibold tracking-tight transition-colors hover:text-primary"
                        onClick={() => handleViewChange("contas")}
                      >
                        Contas
                      </button>
                    </DrawerClose>
                  )}
                </div>
              </DrawerContent>
            </Drawer>

            {shouldShowManualTransactionCta ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsManualTransactionDrawerOpen(true)}
              >
                Adicionar transação
              </Button>
            ) : null}
          </div>
        ) : shouldRenderAnalysisTabs ? (
          <div
            className={cn(
              "flex flex-col gap-4",
              shouldShowManualTransactionCta
                ? "sm:flex-row sm:items-center sm:justify-between"
                : "items-center sm:flex-row sm:justify-center"
            )}
          >
            <Tabs
              className="w-full sm:w-auto"
              value={analysisTabValue}
              onValueChange={value =>
                handleViewChange(value as AnalysisFinancesViewKey)
              }
            >
              <TabsList className="grid h-auto w-full grid-cols-3 gap-1 rounded-xl bg-muted p-1 sm:w-auto">
                <TabsTrigger value="financas">Gastos</TabsTrigger>
                <TabsTrigger value="receitas">Receitas</TabsTrigger>
                <TabsTrigger value="resultado">Resultado</TabsTrigger>
              </TabsList>
            </Tabs>

            {shouldShowManualTransactionCta ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsManualTransactionDrawerOpen(true)}
              >
                Adicionar transação
              </Button>
            ) : null}
          </div>
        ) : null}

        {showManualTransactionCta && isManualTransactionDrawerOpen ? (
          <ManualTransactionDrawer
            open={isManualTransactionDrawerOpen}
            onOpenChange={setIsManualTransactionDrawerOpen}
          />
        ) : null}

        {currentView === "financas" && selectedExpenseCategory && (
          <div className="flex items-center justify-between p-4 bg-white border rounded-lg">
            <div className="flex items-center gap-4">
              <CategoryIcon
                categoryName={selectedExpenseCategory}
                type="expenses"
                size="lg"
                backgroundColor={expenseCategoryColors?.backgroundColor}
              />
              <p className="font-semibold text-lg text-black">
                {selectedExpenseCategory}
              </p>
            </div>
            <button
              onClick={() =>
                handleExpenseCategoryClick(selectedExpenseCategory)
              }
              className="p-2 hover:bg-gray-100 rounded-full transition-colors"
              aria-label="Voltar para categorias"
            >
              <X className="h-6 w-6 text-black" />
            </button>
          </div>
        )}

        {currentView === "receitas" && selectedIncomeCategory && (
          <div className="flex items-center justify-between p-4 bg-white border rounded-lg">
            <div className="flex items-center gap-4">
              <CategoryIcon
                categoryName={selectedIncomeCategory}
                type="income"
                size="lg"
                backgroundColor={incomeCategoryColors?.backgroundColor}
              />
              <p className="font-semibold text-lg text-black">
                {selectedIncomeCategory}
              </p>
            </div>
            <button
              onClick={() => handleIncomeCategoryClick(selectedIncomeCategory)}
              className="p-2 hover:bg-gray-100 rounded-full transition-colors"
              aria-label="Voltar para categorias"
            >
              <X className="h-6 w-6 text-black" />
            </button>
          </div>
        )}

        {currentView === "financas" ? (
          <>
            {shouldShowExpenseLoadingState ? (
              <div className="space-y-4">
                <Skeleton className="h-72 w-full rounded-lg" />
              </div>
            ) : shouldShowExpenseErrorState ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-muted-foreground">
                  Não foi possível carregar os gastos divididos agora.
                </p>
              </div>
            ) : (
              hasExpenseChartData && (
                <MonthlyAnalysis
                  expenses={
                    selectedExpenseCategory
                      ? adjustedExpenseCategoryMonthlyData
                      : expenseChartData
                  }
                  selectedMonth={expenseMonthIndex}
                  onMonthSelect={monthIndex =>
                    setSelectedExpenseMonth(monthIndex)
                  }
                  categoryMonthlyAverage={
                    selectedExpenseCategory
                      ? adjustedExpenseCategoryAverage
                      : undefined
                  }
                  categoryMonthTotal={
                    selectedExpenseCategory
                      ? adjustedExpenseCategoryMonthTotal
                      : undefined
                  }
                  selectedCategoryColor={expenseCategoryColors?.progressColor}
                />
              )
            )}

            {shouldShowExpenseLoadingState ? (
              <div className="space-y-4">
                <Skeleton className="h-12 w-full rounded-lg" />
                <Skeleton className="h-48 w-full rounded-lg" />
              </div>
            ) : shouldShowExpenseErrorState ? null : (
              <div className="space-y-4">
                {selectedMonthExpenseTotal === 0 ? (
                  <div className="flex items-center justify-center py-12">
                    <p className="text-muted-foreground">
                      Nenhuma transação no mês selecionado
                    </p>
                  </div>
                ) : (
                  <CategoryList
                    categories={selectedExpenseCategories}
                    type="expenses"
                    onCategoryClick={handleExpenseCategoryClick}
                    selectedCategory={selectedExpenseCategory}
                  />
                )}
                {selectedExpenseCategory && (
                  <CategoryTransactionList
                    transactions={expenseCategoryTransactions}
                  />
                )}
              </div>
            )}
          </>
        ) : currentView === "cartoes" ? (
          <CreditCardsOverview
            creditCards={creditCards}
            isLoadingCreditCards={isLoadingCreditCards}
            accountSelectionScopeKey={accountSelectionScopeKey}
            useCreditCardStatementTransactionsHook={
              useCreditCardStatementTransactionsHook
            }
          />
        ) : currentView === "contas" ? (
          <div className="space-y-6">
            {isLoadingAccounts ? (
              <div className="space-y-4 rounded-xl border border-[#e9ecf2] bg-white p-6">
                <Skeleton className="h-10 w-32 mx-auto" />
                <Skeleton className="h-20 w-full rounded-lg" />
                <Skeleton className="h-20 w-full rounded-lg" />
              </div>
            ) : errorAccounts ? (
              <div className="rounded-xl border border-[#e9ecf2] bg-white p-6">
                <p className="text-center text-muted-foreground">
                  Não foi possível carregar as contas.
                </p>
              </div>
            ) : accounts.length === 0 ? (
              <div className="rounded-xl border border-[#e9ecf2] bg-white p-6">
                <p className="text-center text-muted-foreground">
                  Nenhuma conta encontrada.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#e9ecf2] bg-white px-6 pb-6 pt-6">
                <div className="mb-8 flex flex-col items-center gap-0.5 text-center">
                  <span className="pt-4 text-lg font-normal text-[#020817]">
                    Saldo total
                  </span>
                  <span className="text-[30px] font-bold leading-9 tracking-[-0.03em] text-[#020817]">
                    {formatCurrency(totalSelectedAccountBalance)}
                  </span>
                </div>

                <div
                  className={cn(
                    "grid gap-3",
                    accounts.length === 1
                      ? "grid-cols-1"
                      : accounts.length === 2 || accounts.length === 4
                        ? "grid-cols-2"
                        : "grid-cols-2 md:grid-cols-3"
                  )}
                >
                  {accounts.map(account => {
                    const isSelected = selectedAccountIdsSet.has(account.id);
                    const formattedBalance = formatCurrency(
                      account.balance.total
                    );

                    return (
                      <button
                        key={account.id}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${account.bankName.longName} ${formattedBalance}`}
                        onClick={() => handleAccountClick(account.id)}
                        className={cn(
                          "min-w-0 rounded-[14px] border p-3.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0630ea] focus-visible:ring-offset-2",
                          isSelected
                            ? "border-[#d8e1f0] bg-white shadow-[0px_6px_14px_rgba(15,23,42,0.05)]"
                            : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]"
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f2f4f7]">
                            <BankLogo
                              logo={account.organization.logo || undefined}
                              name={account.bankName.shortName}
                              size="md"
                            />
                          </div>
                          <span
                            className={cn(
                              "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border transition-colors",
                              isSelected
                                ? "border-[#0630ea] bg-[#0630ea] text-white"
                                : "border-[#d5dbe5] bg-white text-transparent"
                            )}
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={3} />
                          </span>
                        </div>
                        <span className="sr-only">
                          {account.bankName.longName}
                        </span>
                        <p className="mt-3 text-[15px] font-bold leading-5 text-[#0f172a]">
                          {formattedBalance}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                          {account.branch.code} •{" "}
                          {account.branch.number.replace(/^0+/, "")}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!isLoadingAccounts && !errorAccounts && accounts.length > 0 ? (
              <AccountTransactionsList
                transactions={accountTransactions}
                isInitialLoading={isLoadingAccountTransactions}
                isFetchingNextPage={isFetchingNextAccountTransactionsPage}
                hasMore={hasMoreAccountTransactions}
                onLoadMore={handleLoadMoreAccountTransactions}
                errorMessage={
                  accountTransactionsError
                    ? "Não foi possível carregar as transações das contas."
                    : null
                }
                emptyMessage="Nenhuma transação encontrada para as contas selecionadas."
              />
            ) : null}
          </div>
        ) : currentView === "receitas" ? (
          <>
            {shouldShowIncomeLoadingState ? (
              <div className="space-y-4">
                <Skeleton className="h-72 w-full rounded-lg" />
              </div>
            ) : shouldShowIncomeErrorState ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-muted-foreground">
                  Não foi possível carregar as receitas divididas agora.
                </p>
              </div>
            ) : (
              hasIncomeChartData && (
                <MonthlyAnalysis
                  expenses={
                    selectedIncomeCategory
                      ? adjustedIncomeCategoryMonthlyData
                      : incomeChartData
                  }
                  type="income"
                  selectedMonth={incomeMonthIndex}
                  onMonthSelect={monthIndex =>
                    setSelectedIncomeMonth(monthIndex)
                  }
                  categoryMonthlyAverage={
                    selectedIncomeCategory
                      ? adjustedIncomeCategoryAverage
                      : undefined
                  }
                  categoryMonthTotal={
                    selectedIncomeCategory
                      ? adjustedIncomeCategoryMonthTotal
                      : undefined
                  }
                  selectedCategoryColor={incomeCategoryColors?.progressColor}
                />
              )
            )}

            {shouldShowIncomeLoadingState ? (
              <div className="space-y-4">
                <Skeleton className="h-12 w-full rounded-lg" />
                <Skeleton className="h-48 w-full rounded-lg" />
              </div>
            ) : shouldShowIncomeErrorState ? null : (
              <div className="space-y-4">
                {selectedMonthIncomeTotal === 0 ? (
                  <div className="flex items-center justify-center py-12">
                    <p className="text-muted-foreground">
                      Ainda não há receitas
                    </p>
                  </div>
                ) : (
                  <CategoryList
                    categories={selectedIncomeCategories}
                    type="income"
                    onCategoryClick={handleIncomeCategoryClick}
                    selectedCategory={selectedIncomeCategory}
                  />
                )}
                {selectedIncomeCategory && (
                  <CategoryTransactionList
                    transactions={incomeCategoryTransactions}
                  />
                )}
              </div>
            )}
          </>
        ) : currentView === "resultado" ? (
          <>
            {shouldShowResultLoadingState ? (
              <div className="space-y-4">
                <Skeleton className="h-72 w-full rounded-lg" />
              </div>
            ) : shouldShowResultErrorState ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-muted-foreground">
                  Não foi possível carregar o resultado dividido agora.
                </p>
              </div>
            ) : monthlyResults.length > 0 ? (
              <MonthlyAnalysis
                expenses={monthlyResults}
                type="result"
                selectedMonth={resultMonthIndex}
                onMonthSelect={monthIndex => setSelectedResultMonth(monthIndex)}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </SplitModeContext.Provider>
  );
}

interface SharedFinancesContentProps {
  hooks?: Partial<FinancesViewHooks>;
  monthStartDay?: number;
  accountSelectionScopeKey?: string;
}

export function AnalysisFinancesContent(props: SharedFinancesContentProps) {
  return (
    <FinancesView
      {...props}
      variant="analysis"
      initialView="financas"
      showManualTransactionCta={false}
    />
  );
}

export function CreditCardsFinancesContent(props: SharedFinancesContentProps) {
  return (
    <FinancesView {...props} variant="credit-cards" initialView="cartoes" />
  );
}

export function AccountsFinancesContent(props: SharedFinancesContentProps) {
  return <FinancesView {...props} variant="accounts" initialView="contas" />;
}

export default FinancesView;
