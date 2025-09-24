"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { MonthlyExpenses } from "@/components/monthly-expenses";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAccounts } from "@/hooks/use-accounts";
import { useAllTransactions } from "@/hooks/use-all-transactions";
import { getRecentTransactions } from "@/lib/transactions/analysis/date-range";
import { useMemo, useState } from "react";
import { format, subMonths, startOfMonth, isSameMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { useSyncTransactions } from "@/hooks/use-sync-transactions";
import { RecentTransactionsList } from "@/components/recent-transactions-list";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useSyncCreditCardTransactions } from "@/hooks/use-sync-credit-card-transactions";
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
  const { accounts, isLoadingAccounts } = useAccounts();
  const { creditCards, isLoadingCreditCards } = useCreditCards();
  const [currentView, setCurrentView] = useState<
    "financas" | "cartoes" | "contas" | "ganhos" | "resultado"
  >("financas");
  const {
    syncCreditCardTransactions,
    isSyncingCreditCardTransactions,
    completedCreditCardTransactions,
    resetSyncingCreditCardTransactions,
  } = useSyncCreditCardTransactions();
  const {
    syncTransactions,
    isSyncingTransactions,
    completedTransactions,
    resetSyncingTransactions,
  } = useSyncTransactions();
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    null
  );
  const [selectedFilter, setSelectedFilter] = useState<string>("all");
  const { allTransactions, isLoading } = useAllTransactions();

  const filteredTransactions = useMemo(() => {
    // Filter only debit transactions (outgoing/saídas) for expenses
    const debitTransactions = allTransactions.filter(
      transaction => transaction.creditDebitType === "DEBITO"
    );

    // Filter only credit transactions (incoming/entradas) for gains
    const creditTransactions = allTransactions.filter(
      transaction => transaction.creditDebitType === "CREDITO"
    );

    // Choose which transactions to use based on current view
    const baseTransactions =
      currentView === "ganhos" ? creditTransactions : debitTransactions;

    if (selectedFilter === "bank") {
      return baseTransactions.filter(
        transaction => transaction.type === "bank"
      );
    }
    if (selectedFilter === "credit-card") {
      return baseTransactions.filter(
        transaction => transaction.type === "credit-card"
      );
    }
    if (selectedAccountId) {
      return baseTransactions.filter(
        transaction => transaction.accountId === selectedAccountId
      );
    }
    return baseTransactions;
  }, [allTransactions, selectedFilter, selectedAccountId, currentView]);

  const last6MonthsTransactions = getRecentTransactions(
    filteredTransactions,
    180
  );
  const monthlyExpenses = last6MonthsTransactions.map(transaction => ({
    date: transaction.dateTime,
    total: transaction.amount,
  }));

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
            : transaction.amount.amount;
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

  const handleRefreshTransactions = () => {
    resetSyncingTransactions();
    resetSyncingCreditCardTransactions();
    accounts.forEach(account => {
      syncTransactions(account);
    });
    creditCards.forEach(creditCard => {
      syncCreditCardTransactions(creditCard);
    });
  };

  const handleViewChange = (view: "financas" | "cartoes") => {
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
                    ? "Despesas"
                    : currentView === "cartoes"
                      ? "Cartões"
                      : currentView === "contas"
                        ? "Contas"
                        : currentView === "ganhos"
                          ? "Ganhos"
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
                      Despesas
                    </button>
                  </DrawerClose>
                )}
                {currentView !== "ganhos" && (
                  <DrawerClose asChild>
                    <button
                      className="text-3xl font-semibold tracking-tight cursor-pointer hover:text-primary transition-colors"
                      onClick={() => handleViewChange("ganhos")}
                    >
                      Ganhos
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

          <div className="flex gap-2">
            <Select
              value={selectedFilter}
              onValueChange={value => {
                setSelectedFilter(value);
                if (value !== "account") {
                  setSelectedAccountId(null);
                }
              }}
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Filtrar por tipo" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as transações</SelectItem>
                <SelectItem value="bank">Conta bancária</SelectItem>
                <SelectItem value="credit-card">Cartão de crédito</SelectItem>
                <SelectItem value="account">Por conta específica</SelectItem>
              </SelectContent>
            </Select>
            {selectedFilter === "account" && (
              <Select
                value={selectedAccountId || ""}
                onValueChange={value => setSelectedAccountId(value || null)}
              >
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Selecionar conta" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map(account => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.brandName} - {account.branch.number}
                    </SelectItem>
                  ))}
                  {creditCards.map(creditCard => (
                    <SelectItem key={creditCard.id} value={creditCard.id}>
                      {creditCard.brandName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>

        {(isSyncingTransactions || isSyncingCreditCardTransactions) && (
          <Progress value={progress} className="w-full" />
        )}

        {currentView === "financas" ? (
          <>
            {monthlyExpenses.length > 0 && (
              <MonthlyExpenses expenses={monthlyExpenses} />
            )}

            <div className="space-y-4">
              {(isLoading || isLoadingAccounts || isLoadingCreditCards) &&
              allTransactions.length === 0 ? (
                <Skeleton className="h-[400px] w-full" />
              ) : (
                <RecentTransactionsList transactions={filteredTransactions} />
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
            {monthlyExpenses.length > 0 && (
              <MonthlyExpenses expenses={monthlyExpenses} type="gains" />
            )}

            <div>
              {isLoading ? (
                <div className="space-y-4">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-full" />
                </div>
              ) : (
                <RecentTransactionsList transactions={filteredTransactions} />
              )}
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
