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
import { formatCurrency } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useHomeFinancialSummary } from "@/hooks/use-home-financial-summary";

export function BankAccountsOverview() {
  const { accounts } = useAccounts();
  const {
    homeFinancialSummary,
    isLoadingHomeFinancialSummary,
    errorHomeFinancialSummary,
  } = useHomeFinancialSummary();
  const router = useRouter();
  const fallbackTotalBalance = accounts.reduce(
    (total, account) => total + account.balance.available,
    0
  );

  const handleCardClick = () => {
    router.push("/financas");
  };

  const renderSummaryValue = (value: number) => {
    if (isLoadingHomeFinancialSummary) {
      return <Skeleton className="h-4 w-20 mt-1" />;
    }

    if (errorHomeFinancialSummary || !homeFinancialSummary) {
      return <span className="font-medium text-sm">Em breve</span>;
    }

    return <span className="font-medium text-sm">{formatCurrency(value)}</span>;
  };

  if (accounts.length === 0) {
    return (
      <div className="col-span-1 md:col-span-2">
        <Card
          className="shadow-none cursor-pointer lg:hover:bg-muted/80 transition-colors group rounded-3xl overflow-hidden"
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
        className="shadow-none cursor-pointer lg:hover:bg-muted/80 transition-colors group rounded-3xl overflow-hidden"
        onClick={handleCardClick}
      >
          <CardHeader className="pb-8">
          <CardTitle className="flex items-center justify-center relative">
            <div className="flex flex-col items-center">
              <span className="text-lg font-normal pt-8">Saldo total</span>
              {isLoadingHomeFinancialSummary ? (
                <Skeleton className="h-9 w-44 mt-2" />
              ) : errorHomeFinancialSummary || !homeFinancialSummary ? (
                <span className="text-3xl font-bold">
                  {formatCurrency(fallbackTotalBalance)}
                </span>
              ) : (
                <span className="text-3xl font-bold">
                  {formatCurrency(homeFinancialSummary.totalBalance)}
                </span>
              )}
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
                {/* Receitas */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">
                    Receitas
                  </span>
                  <div className="flex items-center gap-1">
                    <TrendingUp className="h-4 w-4 text-green-500" />
                    <div className="text-green-500">
                      {renderSummaryValue(
                        homeFinancialSummary?.income.currentPeriodTotal ?? 0
                      )}
                    </div>
                  </div>
                </div>

                {/* Gastos */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">Gastos</span>
                  <div className="flex items-center gap-1">
                    <TrendingDown className="h-4 w-4 text-red-500" />
                    <div className="text-red-500">
                      {renderSummaryValue(
                        homeFinancialSummary?.expenses.currentPeriodTotal ?? 0
                      )}
                    </div>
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
                  {renderSummaryValue(
                    homeFinancialSummary?.creditCards.totalBill ?? 0
                  )}
                </div>

                {/* Limite */}
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-sm">Limite</span>
                  {renderSummaryValue(
                    homeFinancialSummary?.creditCards.totalLimit ?? 0
                  )}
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
