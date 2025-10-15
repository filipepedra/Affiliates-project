"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { MonthlyAnalysis } from "@/components/monthly-analysis";
import { useAccounts } from "@/hooks/use-accounts";
import { useAllTransactions } from "@/hooks/use-all-transactions";
import {
  useUnifiedTransactions,
  useUnifiedTransactionsForMonth,
} from "@/hooks/use-unified-transactions";
import { useCategoryTransactions } from "@/hooks/use-category-transactions";
import { CategoryTransactionList } from "@/components/category-transaction-list";
import { getCategoryIcon, getCategoryColors } from "@/components/category-list";
import { X } from "lucide-react";
import React from "react";
// Removido: getRecentTransactions não é mais usado com dados dinâmicos
import { useMemo, useState } from "react";
import { subMonths, startOfMonth, isSameMonth } from "date-fns";
import { Progress } from "@/components/ui/progress";
import { useSyncTransactions } from "@/hooks/use-sync-transactions";
import { RecentTransactionsList } from "@/components/recent-transactions-list";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useSyncCreditCardTransactions } from "@/hooks/use-sync-credit-card-transactions";
import { CategoryList } from "@/components/category-list";
import { ChevronsUpDown } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerTrigger,
  DrawerClose,
} from "@/components/ui/drawer";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import { BankLogo } from "@/components/bank-logo";

function ExpensesPage() {
  const { accounts } = useAccounts();
  const { creditCards } = useCreditCards();
  const [currentView, setCurrentView] = useState<
    "financas" | "cartoes" | "contas" | "ganhos" | "resultado"
  >("financas");
  const { isSyncingCreditCardTransactions, completedCreditCardTransactions } =
    useSyncCreditCardTransactions();
  const { isSyncingTransactions, completedTransactions } =
    useSyncTransactions();
  const { allTransactions } = useAllTransactions();

  // Estados para mês selecionado
  const [selectedExpenseMonth, setSelectedExpenseMonth] = useState(5); // Mês atual
  const [selectedIncomeMonth, setSelectedIncomeMonth] = useState(5); // Mês atual

  // Estados para categoria selecionada
  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<
    string | null
  >(null);
  const [selectedIncomeCategory, setSelectedIncomeCategory] = useState<
    string | null
  >(null);

  // Hooks para dados unificados
  const { data: expenseData } = useUnifiedTransactions("expenses");
  const { data: incomeData } = useUnifiedTransactions("income");

  // Dados do mês selecionado
  const { data: selectedExpenseCategories } = useUnifiedTransactionsForMonth(
    "expenses",
    selectedExpenseMonth
  );
  const { data: selectedIncomeCategories } = useUnifiedTransactionsForMonth(
    "income",
    selectedIncomeMonth
  );

  // Dados da categoria selecionada
  const {
    transactions: expenseCategoryTransactions,
    monthlyAverage: expenseCategoryAvg,
    monthTotal: expenseCategoryMonthTotal,
    monthlyData: expenseCategoryMonthlyData,
  } = useCategoryTransactions(
    "expenses",
    selectedExpenseMonth,
    selectedExpenseCategory
  );

  const {
    transactions: incomeCategoryTransactions,
    monthlyAverage: incomeCategoryAvg,
    monthTotal: incomeCategoryMonthTotal,
    monthlyData: incomeCategoryMonthlyData,
  } = useCategoryTransactions(
    "income",
    selectedIncomeMonth,
    selectedIncomeCategory
  );

  // Obter cores das categorias selecionadas
  const expenseCategoryColors = selectedExpenseCategory
    ? getCategoryColors(selectedExpenseCategory, "expenses")
    : null;
  const incomeCategoryColors = selectedIncomeCategory
    ? getCategoryColors(selectedIncomeCategory, "income")
    : null;

  // Removido: filteredTransactions não é mais usado com dados dinâmicos

  // Removido: monthlyExpenses não é mais usado com dados dinâmicos

  // Processar dados para gráficos dinâmicos
  const expenseChartData =
    expenseData?.monthlyTotals.map(item => ({
      date: item.month,
      total: item.total,
    })) || [];

  const incomeChartData =
    incomeData?.monthlyTotals.map(item => ({
      date: item.month,
      total: item.total,
    })) || [];

  // Calculate monthly results (entradas - saídas)
  const monthlyResults = useMemo(() => {
    const today = new Date();
    const last6Months = Array.from({ length: 6 }, (_, i) => {
      const date = subMonths(today, i);
      return {
        date: startOfMonth(date),
        total: 0,
      };
    });

    // Calculate credits (entradas) and debits (saídas) for each month
    allTransactions.forEach(transaction => {
      const transactionDate = new Date(transaction.dateTime);
      const monthIndex = last6Months.findIndex(monthData => {
        return isSameMonth(transactionDate, monthData.date);
      });

      if (monthIndex !== -1) {
        const amount =
          typeof transaction.amount === "number"
            ? transaction.amount
            : (transaction.amount as { amount: number }).amount;
        if (transaction.creditDebitType === "CREDITO") {
          last6Months[monthIndex].total += amount;
        } else if (transaction.creditDebitType === "DEBITO") {
          last6Months[monthIndex].total -= amount;
        }
      }
    });

    const result = last6Months.reverse();
    console.log("Monthly Results:", result);
    return result;
  }, [allTransactions]);

  // Calculate sync progress
  const totalSyncs = (accounts?.length ?? 0) + (creditCards?.length ?? 0);
  const completedSyncs =
    completedTransactions.size + completedCreditCardTransactions.size;
  // If there are no completed syncs, show 10% progress
  const progress =
    totalSyncs > 0 ? (completedSyncs / totalSyncs || 0.1) * 100 : 0;

  // const handleRefreshTransactions = () => {
  //   resetSyncingTransactions();
  //   resetSyncingCreditCardTransactions();
  //   accounts.forEach(account => {
  //     syncTransactions(account);
  //   });
  //   creditCards.forEach(creditCard => {
  //     syncCreditCardTransactions(creditCard);
  //   });
  // };

  const handleViewChange = (
    view: "financas" | "cartoes" | "contas" | "ganhos" | "resultado"
  ) => {
    setCurrentView(view);
    // Resetar categorias selecionadas ao trocar de view
    setSelectedExpenseCategory(null);
    setSelectedIncomeCategory(null);
  };

  // Handler para clique em categoria
  const handleExpenseCategoryClick = (categoryName: string) => {
    if (selectedExpenseCategory === categoryName) {
      setSelectedExpenseCategory(null);
    } else {
      setSelectedExpenseCategory(categoryName);
    }
    // Scroll para o topo após mudança de estado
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
    // Scroll para o topo após mudança de estado
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 100);
  };

  return (
    <Layout>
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

        {/* Caixa da categoria selecionada - aparece abaixo do título */}
        {currentView === "financas" && selectedExpenseCategory && (
          <div className="flex items-center justify-between p-4 bg-white border rounded-lg">
            <div className="flex items-center gap-4">
              {/* Icon Circle */}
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
            {/* X Button */}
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
              {/* Icon Circle */}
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
            {/* X Button */}
            <button
              onClick={() => handleIncomeCategoryClick(selectedIncomeCategory)}
              className="p-2 hover:bg-gray-100 rounded-full transition-colors"
              aria-label="Voltar para categorias"
            >
              <X className="h-6 w-6 text-black" />
            </button>
          </div>
        )}

        {(isSyncingTransactions || isSyncingCreditCardTransactions) && (
          <Progress value={progress} className="w-full" />
        )}

        {currentView === "financas" ? (
          <>
            {(selectedExpenseCategory
              ? expenseCategoryMonthlyData.length > 0
              : expenseChartData.length > 0) && (
              <MonthlyAnalysis
                expenses={
                  selectedExpenseCategory
                    ? expenseCategoryMonthlyData
                    : expenseChartData
                }
                selectedMonth={selectedExpenseMonth}
                onMonthSelect={monthIndex =>
                  setSelectedExpenseMonth(monthIndex)
                }
                categoryMonthlyAverage={
                  selectedExpenseCategory ? expenseCategoryAvg : undefined
                }
                categoryMonthTotal={
                  selectedExpenseCategory
                    ? expenseCategoryMonthTotal
                    : undefined
                }
                selectedCategoryColor={expenseCategoryColors?.progressColor}
              />
            )}

            <div className="space-y-4">
              <CategoryList
                categories={selectedExpenseCategories}
                type="expenses"
                onCategoryClick={handleExpenseCategoryClick}
                selectedCategory={selectedExpenseCategory}
              />
              {selectedExpenseCategory && (
                <CategoryTransactionList
                  transactions={expenseCategoryTransactions}
                />
              )}
            </div>
          </>
        ) : currentView === "cartoes" ? (
          <CreditCardsOverview />
        ) : currentView === "contas" ? (
          <div className="space-y-6">
            {/* Accounts Overview */}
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

              {/* Accounts List */}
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

            {/* Transactions List */}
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
                selectedMonth={selectedIncomeMonth}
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
              <CategoryList
                categories={selectedIncomeCategories}
                type="income"
                onCategoryClick={handleIncomeCategoryClick}
                selectedCategory={selectedIncomeCategory}
              />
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
    </Layout>
  );
}

export default withAuth(ExpensesPage);
