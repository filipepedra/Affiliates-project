"use client";

import { DashboardShell } from "@/components/dashboard-shell";
import { LastXDaysExpenses } from "@/components/last-x-days-expenses";
import { RecentTransactions } from "@/components/recent-transactions";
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
import { format } from "date-fns";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSyncTransactions } from "@/hooks/use-sync-transactions";

export default function ExpensesPage() {
  const { accounts, isLoadingAccounts } = useAccounts();
  const {
    syncTransactions,
    isSyncingTransactions,
    completedTransactions,
    resetSyncingTransactions,
  } = useSyncTransactions();
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    null,
  );
  const { transactions, isLoading } = useAllTransactions();

  const filteredTransactions = selectedAccountId
    ? transactions.filter(
        (transaction) => transaction.accountId === selectedAccountId,
      )
    : transactions;

  const last7DaysTransactions = getRecentTransactions(filteredTransactions, 70);
  const last7DaysExpenses = last7DaysTransactions.map((transaction) => ({
    date: format(transaction.dateTime, "yyyy-MM-dd"),
    total: transaction.amount,
  }));

  // Calculate sync progress
  const totalSyncs = accounts?.length ?? 0;
  const completedSyncs = completedTransactions.size;
  // If there are no completed syncs, show 10% progress
  const progress =
    totalSyncs > 0 ? (completedSyncs / totalSyncs || 0.1) * 100 : 0;

  const handleRefreshTransactions = () => {
    resetSyncingTransactions();
    accounts.forEach((account) => {
      syncTransactions(account);
    });
  };

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <div className="flex items-center justify-between">
            <h1 className="text-3xl font-bold tracking-tight">Extrato</h1>
            <Button
              variant="ghost"
              size="sm"
              className="gap-2"
              disabled={isSyncingTransactions}
              onClick={handleRefreshTransactions}
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  isSyncingTransactions ? "animate-spin" : ""
                }`}
              />
              <span className="sr-only">Atualizar transações</span>
            </Button>
          </div>
          <p className="text-muted-foreground">
            Visualize e gerencie todas as suas transações
          </p>
        </div>

        {isSyncingTransactions && (
          <Progress value={progress} className="w-full" />
        )}

        {last7DaysExpenses.length > 0 && (
          <LastXDaysExpenses expenses={last7DaysExpenses} />
        )}

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-md">Transações</h2>
            <Select
              value={selectedAccountId || "all"}
              onValueChange={(value) =>
                setSelectedAccountId(value === "all" ? null : value)
              }
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Filtrar por conta" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as contas</SelectItem>
                {accounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.brandName} - {account.branch.number}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(isLoading || isLoadingAccounts) && transactions.length === 0 ? (
            <Skeleton className="h-[400px] w-full" />
          ) : (
            <RecentTransactions transactions={filteredTransactions} />
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
