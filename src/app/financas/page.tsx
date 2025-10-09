"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { MonthlyExpenses } from "@/components/monthly-expenses";
import { useAccounts } from "@/hooks/use-accounts";
import { useAllTransactions } from "@/hooks/use-all-transactions";
import {
  useUnifiedTransactions,
  useUnifiedTransactionsForMonth,
} from "@/hooks/use-unified-transactions";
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

        {(isSyncingTransactions || isSyncingCreditCardTransactions) && (
          <Progress value={progress} className="w-full" />
        )}

        {currentView === "financas" ? (
          <>
            {expenseChartData.length > 0 && (
              <MonthlyExpenses
                expenses={expenseChartData}
                selectedMonth={selectedExpenseMonth}
                onMonthSelect={monthIndex =>
                  setSelectedExpenseMonth(monthIndex)
                }
              />
            )}

            <div className="space-y-4">
              <CategoryList
                categories={selectedExpenseCategories}
                type="expenses"
              />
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
            {incomeChartData.length > 0 && (
              <MonthlyExpenses
                expenses={incomeChartData}
                type="gains"
                selectedMonth={selectedIncomeMonth}
                onMonthSelect={monthIndex => setSelectedIncomeMonth(monthIndex)}
              />
            )}

            <div className="space-y-4">
              <CategoryList
                categories={selectedIncomeCategories}
                type="income"
              />
            </div>
          </>
        ) : currentView === "resultado" ? (
          <>
            {monthlyResults.length > 0 && (
              <MonthlyExpenses expenses={monthlyResults} type="result" />
            )}
          </>
        ) : null}
      </div>
    </Layout>
  );
}

export default withAuth(ExpensesPage);
