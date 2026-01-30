"use client";

import React, { useMemo, useState } from "react";
import { MonthlyAnalysis } from "@/components/monthly-analysis";
import { CategoryTransactionList } from "@/components/category-transaction-list";
import {
  CategoryList,
  getCategoryColors,
  getCategoryIcon,
} from "@/components/category-list";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { ChevronsUpDown, X, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useUnifiedTransactions,
  useUnifiedTransactionsForMonth,
} from "@/hooks/use-unified-transactions";
import { useAccounts } from "@/hooks/use-accounts";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useAllTransactions } from "@/hooks/use-all-transactions";
import {
  useCategoryTransactions,
  type CategoryTransaction,
} from "@/hooks/use-category-transactions";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import { RecentTransactionsList } from "@/components/recent-transactions-list";
import { BankLogo } from "@/components/bank-logo";
import { useInitialMonth } from "@/hooks/use-initial-month";
import { useCurrentUser } from "@/hooks/use-current-user";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";
import { useUserSplits } from "@/hooks/use-user-splits";
import { SplitModeToggle } from "@/components/finances/SplitModeToggle";
import {
  SplitModeContext,
  SplitModeContextValue,
} from "@/components/finances/SplitModeContext";
import {
  SplitViewMode,
  adjustMonthlyTotalsForSplitMode,
  adjustCategoryMonthlyTotalsForSplitMode,
  adjustCategoryTotalsForSplitMode,
  filterSplitsForMonth,
  shouldShowTransaction,
} from "@/lib/split-view-utils";
import { calculateMonthlyAverage } from "@/hooks/unified-transactions-shared";

type UseAccountsHook = () => ReturnType<typeof useAccounts>;
type UseCreditCardsHook = () => ReturnType<typeof useCreditCards>;
type UseAllTransactionsHook = () => ReturnType<typeof useAllTransactions>;
type UseUnifiedTransactionsHook = (
  type: Parameters<typeof useUnifiedTransactions>[0]
) => ReturnType<typeof useUnifiedTransactions>;
type UseUnifiedTransactionsForMonthHook = (
  type: Parameters<typeof useUnifiedTransactionsForMonth>[0],
  monthIndex: Parameters<typeof useUnifiedTransactionsForMonth>[1]
) => ReturnType<typeof useUnifiedTransactionsForMonth>;
type UseCategoryTransactionsHook = (
  type: Parameters<typeof useCategoryTransactions>[0],
  monthIndex: Parameters<typeof useCategoryTransactions>[1],
  categoryName: Parameters<typeof useCategoryTransactions>[2]
) => ReturnType<typeof useCategoryTransactions>;
type UseUserSplitsHook = (months?: number) => ReturnType<typeof useUserSplits>;

type ChartDataItem = {
  date: string;
  label: string;
  total: number;
};

export interface FinancesViewHooks {
  useAccounts: UseAccountsHook;
  useCreditCards: UseCreditCardsHook;
  useAllTransactions: UseAllTransactionsHook;
  useUnifiedTransactions: UseUnifiedTransactionsHook;
  useUnifiedTransactionsForMonth: UseUnifiedTransactionsForMonthHook;
  useCategoryTransactions: UseCategoryTransactionsHook;
  useUserSplits: UseUserSplitsHook;
}

const defaultHooks: FinancesViewHooks = {
  useAccounts,
  useCreditCards,
  useAllTransactions,
  useUnifiedTransactions,
  useUnifiedTransactionsForMonth,
  useCategoryTransactions,
  useUserSplits,
};

interface FinancesViewProps {
  hooks?: Partial<FinancesViewHooks>;
}

export function FinancesView({ hooks }: FinancesViewProps) {
  const {
    useAccounts: useAccountsHook,
    useCreditCards: useCreditCardsHook,
    useAllTransactions: useAllTransactionsHook,
    useUnifiedTransactions: useUnifiedTransactionsHook,
    useUnifiedTransactionsForMonth: useUnifiedTransactionsForMonthHook,
    useCategoryTransactions: useCategoryTransactionsHook,
    useUserSplits: useUserSplitsHook,
  } = {
    ...defaultHooks,
    ...hooks,
  } satisfies FinancesViewHooks;

  const { accounts } = useAccountsHook();
  const { creditCards, isLoadingCreditCards } = useCreditCardsHook();
  const { allTransactions } = useAllTransactionsHook();
  const { user } = useCurrentUser();
  const monthStartDay = user?.monthStartDay || 1;

  const [currentView, setCurrentView] = useState<
    "financas" | "cartoes" | "contas" | "ganhos" | "resultado"
  >("financas");

  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<
    string | null
  >(null);
  const [selectedIncomeCategory, setSelectedIncomeCategory] = useState<
    string | null
  >(null);
  const [splitMode, setSplitMode] = useState<SplitViewMode>("mine");

  const handleSplitModeChange = (newMode: SplitViewMode) => {
    setSplitMode(newMode);
  };

  const {
    splits,
    splitsByTransactionId,
    isLoading: isSplitsLoading,
    hasSplits,
  } = useUserSplitsHook();

  const { data: expenseData } = useUnifiedTransactionsHook("expenses");
  const { data: incomeData } = useUnifiedTransactionsHook("income");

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

  const expenseMonthPeriods = useMemo(
    () => getCustomMonthPeriods(6, monthStartDay),
    [monthStartDay]
  );

  // Apply split mode adjustments to expense chart data
  const expenseChartData = useMemo<ChartDataItem[]>(
    () =>
      adjustMonthlyTotalsForSplitMode(
        rawExpenseChartData,
        splits,
        splitMode,
        expenseMonthPeriods
      ),
    [rawExpenseChartData, splits, splitMode, expenseMonthPeriods]
  );

  const incomeChartData = useMemo(
    () =>
      incomeData?.monthlyTotals.map(item => ({
        date: item.month,
        total: item.total,
        label: item.label,
      })) || [],
    [incomeData]
  );

  const [validatedExpenseMonth, setSelectedExpenseMonth] = useInitialMonth(
    expenseChartData,
    5
  );
  const [validatedIncomeMonth, setSelectedIncomeMonth] = useInitialMonth(
    incomeChartData,
    5
  );

  // Use 0 as fallback when data is empty to satisfy hook call requirements
  // The hooks will handle empty data gracefully with optional chaining
  const expenseMonthIndex = validatedExpenseMonth ?? 0;
  const incomeMonthIndex = validatedIncomeMonth ?? 0;

  const { data: rawSelectedExpenseCategories } =
    useUnifiedTransactionsForMonthHook("expenses", expenseMonthIndex);
  const { data: selectedIncomeCategories } = useUnifiedTransactionsForMonthHook(
    "income",
    incomeMonthIndex
  );

  const selectedExpensePeriod = expenseMonthPeriods[expenseMonthIndex];

  // Filter splits for the selected expense month
  const splitsForSelectedMonth = useMemo(() => {
    if (!selectedExpensePeriod) return [];
    return filterSplitsForMonth(
      splits,
      selectedExpensePeriod.start,
      selectedExpensePeriod.end
    );
  }, [splits, selectedExpensePeriod]);

  // Apply split mode adjustments to categories
  const selectedExpenseCategories = useMemo(() => {
    if (!rawSelectedExpenseCategories) return undefined;
    return adjustCategoryTotalsForSplitMode(
      rawSelectedExpenseCategories,
      splitsForSelectedMonth,
      splitMode
    );
  }, [rawSelectedExpenseCategories, splitsForSelectedMonth, splitMode]);

  const splitTransactionsByCategory = useMemo(() => {
    if (splitMode === "mine") {
      return new Map<string, CategoryTransaction[]>();
    }

    const result = new Map<string, CategoryTransaction[]>();

    for (const split of splitsForSelectedMonth) {
      if (split.paidByCurrentUser) {
        continue;
      }

      const category = split.category || UNCATEGORIZED_LABEL;
      const dateTime = split.transactionDateTime || split.transactionDate;
      if (!dateTime) {
        console.warn(
          "[FinancesView] Split missing transaction date, excluding from drilldown",
          {
            splitId: split.id,
            transactionId: split.unifiedTransactionId,
            category: split.category,
          }
        );
        continue;
      }

      const amountCents =
        splitMode === "mine-and-shared"
          ? split.userShareAmountCents
          : split.totalAmountCents;

      if (!Number.isFinite(amountCents)) {
        console.warn(
          "[FinancesView] Split missing/invalid amount, excluding from drilldown",
          {
            splitId: split.id,
            transactionId: split.unifiedTransactionId,
            amountCents,
          }
        );
        continue;
      }

      const transaction: CategoryTransaction = {
        id: split.unifiedTransactionId,
        transactionName: split.transactionName,
        amount: amountCents / 100,
        dateTime,
        transactionDateTime: split.transactionDateTime ?? null,
        category: split.category,
        creditDebitType: "DEBITO",
      };

      const existing = result.get(category);
      if (existing) {
        existing.push(transaction);
      } else {
        result.set(category, [transaction]);
      }
    }

    return result;
  }, [splitsForSelectedMonth, splitMode]);

  const {
    transactions: rawExpenseCategoryTransactions,
    monthlyAverage: expenseCategoryAvg,
    monthTotal: expenseCategoryMonthTotal,
    monthlyData: expenseCategoryMonthlyData,
  } = useCategoryTransactionsHook(
    "expenses",
    expenseMonthIndex,
    selectedExpenseCategory
  );

  // Filter transactions based on split mode
  const expenseCategoryTransactions = useMemo(() => {
    if (!rawExpenseCategoryTransactions) return [];

    const filteredTransactions = rawExpenseCategoryTransactions.filter(
      transaction => {
        const hasSplit = !!splitsByTransactionId[transaction.id];
        return shouldShowTransaction(hasSplit, splitMode);
      }
    );

    // Skip split merging for "mine" mode because split transactions are already
    // filtered out by shouldShowTransaction, or when category/period is not selected.
    if (
      splitMode === "mine" ||
      !selectedExpenseCategory ||
      !selectedExpensePeriod
    ) {
      return filteredTransactions;
    }

    const splitTransactions =
      splitTransactionsByCategory.get(selectedExpenseCategory) ?? [];

    const mergedTransactions = new Map(
      filteredTransactions.map(transaction => [transaction.id, transaction])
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
    splitsByTransactionId,
    splitMode,
    selectedExpenseCategory,
    selectedExpensePeriod,
    splitTransactionsByCategory,
  ]);

  const {
    transactions: incomeCategoryTransactions,
    monthlyAverage: incomeCategoryAvg,
    monthTotal: incomeCategoryMonthTotal,
    monthlyData: incomeCategoryMonthlyData,
  } = useCategoryTransactionsHook(
    "income",
    incomeMonthIndex,
    selectedIncomeCategory
  );

  const expenseCategoryColors = selectedExpenseCategory
    ? getCategoryColors(selectedExpenseCategory, "expenses")
    : null;
  const incomeCategoryColors = selectedIncomeCategory
    ? getCategoryColors(selectedIncomeCategory, "income")
    : null;

  const monthlyResults = useMemo(() => {
    const periods = getCustomMonthPeriods(6, monthStartDay);
    const result = periods.map(period => ({
      date: period.start,
      label: period.label,
      total: 0,
      periodStart: period.start,
      periodEnd: period.end,
    }));

    allTransactions.forEach(transaction => {
      const transactionDate = new Date(transaction.dateTime);
      const periodIndex = result.findIndex(period => {
        return (
          transactionDate >= period.periodStart &&
          transactionDate <= period.periodEnd
        );
      });

      if (periodIndex !== -1) {
        const amount = transaction.amount;
        if (amount === null || amount === undefined) {
          console.warn(
            "[FinancesView] Transaction with null amount",
            transaction.id
          );
          return;
        }
        if (transaction.creditDebitType === "CREDITO") {
          result[periodIndex].total += amount;
        } else if (transaction.creditDebitType === "DEBITO") {
          result[periodIndex].total -= amount;
        }
      }
    });

    return result.map(({ date, label, total }) => ({ date, label, total }));
  }, [allTransactions, monthStartDay]);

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
    return adjustCategoryMonthlyTotalsForSplitMode(
      expenseCategoryMonthlyData,
      splits,
      splitMode,
      selectedExpenseCategory,
      expenseMonthPeriods
    );
  }, [
    expenseCategoryMonthlyData,
    splits,
    splitMode,
    selectedExpenseCategory,
    expenseMonthPeriods,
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

  // When no splits exist, both “shared” and “mine-and-shared” should fall back to the shared empty state,
  // but only after the splits hook has finished loading so we don't flash it while data is in flight.
  const shouldShowSplitEmptyState =
    splitMode !== "mine" && !hasSplits && !isSplitsLoading;

  const shouldShowSplitLoadingSkeleton =
    splitMode !== "mine" && !hasSplits && isSplitsLoading;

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

  const handleViewChange = (
    view: "financas" | "cartoes" | "contas" | "ganhos" | "resultado"
  ) => {
    setCurrentView(view);
    setSelectedExpenseCategory(null);
    setSelectedIncomeCategory(null);
  };

  const handleExpenseCategoryClick = (categoryName: string) => {
    if (selectedExpenseCategory === categoryName) {
      setSelectedExpenseCategory(null);
    } else {
      setSelectedExpenseCategory(categoryName);
    }
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 100);
  };

  const handleIncomeCategoryClick = (categoryName: string) => {
    if (selectedIncomeCategory === categoryName) {
      setSelectedIncomeCategory(null);
    } else {
      setSelectedIncomeCategory(categoryName);
    }
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 100);
  };

  const splitModeContextValue = useMemo<SplitModeContextValue>(
    () => ({
      mode: splitMode,
      splitsByTransactionId,
    }),
    [splitMode, splitsByTransactionId]
  );

  const splitEmptyState = (
    <EmptyState
      icon={<Users className="h-6 w-6" />}
      titleText="Nenhum gasto dividido"
      bodyText="Acesse a área de divisão de gastos para dividir suas primeiras transações."
    />
  );

  return (
    <SplitModeContext.Provider value={splitModeContextValue}>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Drawer>
            <DrawerTrigger asChild>
              <div className="flex items-center gap-1 cursor-pointer">
                <h1 className="text-3xl font-semibold tracking-tight">
                  {currentView === "financas"
                    ? "Gastos"
                    : currentView === "cartoes"
                      ? "Cartões"
                      : currentView === "contas"
                        ? "Contas"
                        : currentView === "ganhos"
                          ? "Entradas"
                          : "Resultado"}
                </h1>
                <ChevronsUpDown
                  className="h-6 w-6 text-black"
                  strokeWidth={3}
                />
              </div>
            </DrawerTrigger>
            <DrawerContent>
              <div className="flex flex-col items-center justify-center h-full py-8 space-y-6">
                {currentView !== "financas" && (
                  <DrawerClose asChild>
                    <button
                      className="text-3xl font-semibold tracking-tight cursor-pointer hover:text-primary transition-colors"
                      onClick={() => handleViewChange("financas")}
                    >
                      Gastos
                    </button>
                  </DrawerClose>
                )}
                {currentView !== "ganhos" && (
                  <DrawerClose asChild>
                    <button
                      className="text-3xl font-semibold tracking-tight cursor-pointer hover:text-primary transition-colors"
                      onClick={() => handleViewChange("ganhos")}
                    >
                      Entradas
                    </button>
                  </DrawerClose>
                )}
                {currentView !== "resultado" && (
                  <DrawerClose asChild>
                    <button
                      className="text-3xl font-semibold tracking-tight cursor-pointer hover:text-primary transition-colors"
                      onClick={() => handleViewChange("resultado")}
                    >
                      Resultado
                    </button>
                  </DrawerClose>
                )}
                {currentView !== "cartoes" && (
                  <DrawerClose asChild>
                    <button
                      className="text-3xl font-semibold tracking-tight cursor-pointer hover:text-primary transition-colors"
                      onClick={() => handleViewChange("cartoes")}
                    >
                      Cartões
                    </button>
                  </DrawerClose>
                )}
                {currentView !== "contas" && (
                  <DrawerClose asChild>
                    <button
                      className="text-3xl font-semibold tracking-tight cursor-pointer hover:text-primary transition-colors"
                      onClick={() => handleViewChange("contas")}
                    >
                      Contas
                    </button>
                  </DrawerClose>
                )}
              </div>
            </DrawerContent>
          </Drawer>
        </div>

        {currentView === "financas" && (
          <SplitModeToggle value={splitMode} onChange={handleSplitModeChange} />
        )}

        {currentView === "financas" && selectedExpenseCategory && (
          <div className="flex items-center justify-between p-4 bg-white border rounded-lg">
            <div className="flex items-center gap-4">
              <div
                className="flex items-center justify-center w-9 h-9 rounded-full shrink-0"
                style={{
                  backgroundColor: getCategoryColors(selectedExpenseCategory)
                    .backgroundColor,
                }}
              >
                {React.createElement(getCategoryIcon(selectedExpenseCategory), {
                  size: 24,
                  weight: "regular",
                  className: "text-black",
                })}
              </div>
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

        {currentView === "ganhos" && selectedIncomeCategory && (
          <div className="flex items-center justify-between p-4 bg-white border rounded-lg">
            <div className="flex items-center gap-4">
              <div
                className="flex items-center justify-center w-9 h-9 rounded-full shrink-0"
                style={{
                  backgroundColor: getCategoryColors(selectedIncomeCategory)
                    .backgroundColor,
                }}
              >
                {React.createElement(getCategoryIcon(selectedIncomeCategory), {
                  size: 24,
                  weight: "regular",
                  className: "text-black",
                })}
              </div>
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
            {shouldShowSplitLoadingSkeleton ? (
              <div className="space-y-4">
                <Skeleton className="h-72 w-full rounded-lg" />
              </div>
            ) : shouldShowSplitEmptyState ? (
              splitEmptyState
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

            <div className="space-y-4">
              {shouldShowSplitLoadingSkeleton ? (
                <>
                  <Skeleton className="h-12 w-full rounded-lg" />
                  <Skeleton className="h-48 w-full rounded-lg" />
                </>
              ) : (
                !shouldShowSplitEmptyState && (
                  <>
                    {selectedMonthExpenseTotal === 0 ? (
                      splitMode !== "mine" ? (
                        <div className="flex items-center justify-center py-12">
                          <p className="text-muted-foreground">
                            Nenhuma transação no mês selecionado
                          </p>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center py-12">
                          <p className="text-muted-foreground">
                            Ainda não há gastos
                          </p>
                        </div>
                      )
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
                  </>
                )
              )}
            </div>
          </>
        ) : currentView === "cartoes" ? (
          <CreditCardsOverview
            creditCards={creditCards}
            isLoadingCreditCards={isLoadingCreditCards}
          />
        ) : currentView === "contas" ? (
          <div className="space-y-6">
            <div className="rounded-lg border p-6">
              <div className="flex items-center justify-center relative mb-6">
                <div className="flex flex-col items-center">
                  <span className="text-lg font-normal pt-2">Saldo total</span>
                  <span className="text-3xl font-bold">
                    R${" "}
                    {accounts
                      .reduce(
                        (acc, account) => acc + account.balance.available,
                        0
                      )
                      .toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {accounts.map(account => (
                  <div
                    key={account.id}
                    className="flex items-center justify-between rounded-lg border p-4 bg-white max-w-[400px] mx-auto"
                  >
                    <div className="flex items-center space-x-4">
                      <BankLogo
                        logo={account.organization.logo || undefined}
                        name={account.bankName.shortName}
                        size="lg"
                      />
                      <div>
                        <p className="font-medium">
                          {account.bankName.longName}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {account.branch.code} •{" "}
                          {account.branch.number.replace(/^0+/, "")}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">
                        R${" "}
                        {account.balance.available.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <RecentTransactionsList transactions={allTransactions} />
          </div>
        ) : currentView === "ganhos" ? (
          <>
            {(selectedIncomeCategory
              ? incomeCategoryMonthlyData.length > 0
              : incomeChartData.length > 0) && (
              <MonthlyAnalysis
                expenses={
                  selectedIncomeCategory
                    ? incomeCategoryMonthlyData
                    : incomeChartData
                }
                type="gains"
                selectedMonth={incomeMonthIndex}
                onMonthSelect={monthIndex => setSelectedIncomeMonth(monthIndex)}
                categoryMonthlyAverage={
                  selectedIncomeCategory ? incomeCategoryAvg : undefined
                }
                categoryMonthTotal={
                  selectedIncomeCategory ? incomeCategoryMonthTotal : undefined
                }
                selectedCategoryColor={incomeCategoryColors?.progressColor}
              />
            )}

            <div className="space-y-4">
              {selectedMonthIncomeTotal === 0 ? (
                <div className="flex items-center justify-center py-12">
                  <p className="text-muted-foreground">Ainda não há entradas</p>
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
          </>
        ) : currentView === "resultado" ? (
          <>
            {monthlyResults.length > 0 && (
              <MonthlyAnalysis expenses={monthlyResults} type="result" />
            )}
          </>
        ) : null}
      </div>
    </SplitModeContext.Provider>
  );
}

export default FinancesView;
