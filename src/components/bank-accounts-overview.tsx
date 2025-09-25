"use client";

import { useAccounts } from "@/hooks/use-accounts";
import { BankLogo } from "@/components/bank-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ArrowUpRight,
  BarChart3,
  CreditCard,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useAllTransactions } from "@/hooks/use-all-transactions";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useMemo } from "react";
import { isAfter, subMonths, startOfMonth } from "date-fns";

const removeLeadingZeros = (number: string) => {
  return number.replace(/^0+/, "");
};

export function BankAccountsOverview() {
  const { accounts } = useAccounts();
  const { allTransactions } = useAllTransactions();
  const { creditCards } = useCreditCards();
  const router = useRouter();

  const handleCardClick = () => {
    router.push("/financas");
  };

  const totalBalance = accounts.reduce(
    (acc, account) => acc + account.balance.available,
    0
  );

  // Calculate gains and expenses for current month
  const currentMonthData = useMemo(() => {
    const now = new Date();
    const currentMonth = startOfMonth(now);

    const currentMonthTransactions = allTransactions.filter(transaction => {
      const transactionDate = new Date(transaction.dateTime);
      return isAfter(transactionDate, currentMonth);
    });

    const gains = currentMonthTransactions
      .filter(t => t.creditDebitType === "CREDITO")
      .reduce(
        (sum, t) =>
          sum + (typeof t.amount === "number" ? t.amount : t.amount.amount),
        0
      );

    const expenses = currentMonthTransactions
      .filter(t => t.creditDebitType === "DEBITO")
      .reduce(
        (sum, t) =>
          sum + (typeof t.amount === "number" ? t.amount : t.amount.amount),
        0
      );

    return { gains, expenses };
  }, [allTransactions]);

  // Calculate total bill amount for credit cards
  const totalBillAmount = useMemo(() => {
    return creditCards.reduce((total, card) => {
      if (card.bills.length > 0) {
        const currentBill = card.bills.reduce((latest, bill) => {
          return isAfter(bill.dueDate, latest.dueDate) ? bill : latest;
        });
        return total + currentBill.billTotalAmount;
      }
      return total;
    }, 0);
  }, [creditCards]);

  // Calculate total limit for credit cards
  const totalLimit = useMemo(() => {
    return creditCards.reduce((total, card) => {
      if (card.limits.length > 0) {
        return total + card.limits[0].limitAmount;
      }
      return total;
    }, 0);
  }, [creditCards]);

  if (accounts.length === 0) {
    return (
      <div className="col-span-1 md:col-span-2">
        <Card
          className="bg-muted shadow-none cursor-pointer hover:bg-muted/80 transition-colors group rounded-3xl overflow-hidden"
          onClick={handleCardClick}
        >
          <CardHeader>
            <CardTitle>Contas Bancárias</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Nenhuma conta conectada
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="col-span-1 md:col-span-2">
      <Card
        className="bg-muted shadow-none cursor-pointer hover:bg-muted/80 transition-colors group rounded-3xl overflow-hidden"
        onClick={handleCardClick}
      >
        <CardHeader className="pb-8">
          <CardTitle className="flex items-center justify-center relative">
            <div className="flex flex-col items-center">
              <span className="text-lg font-normal pt-8">Saldo total</span>
              <span className="text-3xl font-bold">
                R${" "}
                {totalBalance.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                })}
              </span>
            </div>
            <ArrowUpRight className="h-7 w-7 text-black absolute top-0 right-0 transition-all duration-200 ease-in-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          {/* Financial Overview */}
          <div className="flex flex-row gap-16 justify-center mb-8 max-w-[500px] mx-auto">
            {/* Análises */}
            <div className="space-y-3">
              <div className="flex items-center gap-1">
                <BarChart3 className="h-5 w-5 text-muted-foreground" />
                <span className="text-muted-foreground font-normal">
                  Análises
                </span>
              </div>

              <div className="space-y-2">
                {/* Ganhos */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">Ganhos</span>
                  <div className="flex items-center gap-1">
                    <TrendingUp className="h-4 w-4 text-green-500" />
                    <span className="text-green-500 font-medium text-sm">
                      R${" "}
                      {currentMonthData.gains.toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>

                {/* Despesas */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">
                    Despesas
                  </span>
                  <div className="flex items-center gap-1">
                    <TrendingDown className="h-4 w-4 text-red-500" />
                    <span className="text-red-500 font-medium text-sm">
                      R${" "}
                      {currentMonthData.expenses.toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Cartões */}
            <div className="space-y-3">
              <div className="flex items-center gap-1">
                <CreditCard className="h-5 w-5 text-muted-foreground" />
                <span className="text-muted-foreground font-normal">
                  Cartões
                </span>
              </div>

              <div className="space-y-2">
                {/* Fatura */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">Fatura</span>
                  <span className="font-medium text-sm">
                    R${" "}
                    {totalBillAmount.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>

                {/* Limite */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">Limite</span>
                  <span className="font-medium text-sm">
                    R${" "}
                    {totalLimit.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Accounts List */}
          <div className="space-y-4">
            {accounts.map(account => {
              return (
                <div
                  key={account.id}
                  className="flex items-center justify-between rounded-lg border p-4 bg-white transition-all max-w-[400px] mx-auto"
                >
                  <div className="flex items-center space-x-4">
                    <BankLogo
                      logo={account.organization.logo || undefined}
                      name={account.bankName.shortName}
                      size="lg"
                    />
                    <div>
                      <p className="font-medium">{account.bankName.longName}</p>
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
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
