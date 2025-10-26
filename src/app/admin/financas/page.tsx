"use client";

import { useMemo, useState } from "react";
import { Layout } from "@/components/layout";
import {
  FinancesView,
  type FinancesViewHooks,
} from "@/components/finances/FinancesView";
import { useAdminUsers } from "@/hooks/use-admin-users";
import { useAdminAccounts } from "@/hooks/use-admin-accounts";
import { useAdminCreditCards } from "@/hooks/use-admin-credit-cards";
import { useAdminAllTransactions } from "@/hooks/use-admin-all-transactions";
import {
  useAdminUnifiedTransactions,
  useAdminUnifiedTransactionsForMonth,
} from "@/hooks/use-admin-unified-transactions";
import { useAdminCategoryTransactions } from "@/hooks/use-admin-category-transactions";
import {
  useAdminSyncCreditCardTransactions,
  useAdminSyncTransactions,
} from "@/hooks/use-admin-sync-transactions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminFinancasPage() {
  const { users, isLoading, error } = useAdminUsers();
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>();

  const selectedUser = useMemo(
    () => users.find(user => user.id === selectedUserId),
    [users, selectedUserId]
  );

  const financesHooks = useMemo<Partial<FinancesViewHooks>>(
    () => ({
      useAccounts: () => useAdminAccounts(selectedUserId),
      useCreditCards: () => useAdminCreditCards(selectedUserId),
      useAllTransactions: () => useAdminAllTransactions(selectedUserId),
      useUnifiedTransactions: type =>
        useAdminUnifiedTransactions(type, selectedUserId),
      useUnifiedTransactionsForMonth: (type, monthIndex) =>
        useAdminUnifiedTransactionsForMonth(type, monthIndex, selectedUserId),
      useCategoryTransactions: (type, monthIndex, categoryName) =>
        useAdminCategoryTransactions(
          type,
          monthIndex,
          categoryName,
          selectedUserId
        ),
      useSyncTransactions: () => useAdminSyncTransactions(),
      useSyncCreditCardTransactions: () => useAdminSyncCreditCardTransactions(),
    }),
    [selectedUserId]
  );

  return (
    <Layout showTellerButton={false}>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Dashboard Financeiro (Admin)
          </h1>
          <p className="text-sm text-muted-foreground">
            Selecione um usuário para visualizar o painel financeiro com os
            dados consolidados.
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <span className="text-sm font-medium">Usuário</span>
            {isLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : error ? (
              <Card className="border-destructive">
                <CardContent className="py-3 text-sm text-destructive">
                  Não foi possível carregar a lista de usuários.
                </CardContent>
              </Card>
            ) : (
              <Select
                value={selectedUserId}
                onValueChange={value => setSelectedUserId(value)}
                disabled={users.length === 0}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um usuário" />
                </SelectTrigger>
                <SelectContent>
                  {users.map(user => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.email}
                      {user.name ? ` — ${user.name}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {selectedUser && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-medium">
                  Usuário selecionado
                </CardTitle>
                <CardDescription className="text-sm">
                  {selectedUser.email}
                  {selectedUser.name ? ` • ${selectedUser.name}` : ""}
                </CardDescription>
              </CardHeader>
            </Card>
          )}
        </div>

        {selectedUserId ? (
          <FinancesView hooks={financesHooks} />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Selecione um usuário para continuar</CardTitle>
              <CardDescription>
                Escolha um usuário acima para carregar o dashboard financeiro.
              </CardDescription>
            </CardHeader>
          </Card>
        )}
      </div>
    </Layout>
  );
}
