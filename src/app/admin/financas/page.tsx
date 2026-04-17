"use client";

import { Layout } from "@/components/layout";
import { FinancesView } from "@/components/finances/FinancesView";
import { useAdminFinancesHooks } from "@/hooks/use-admin-finances-hooks";
import { useAdminUserSelection } from "@/hooks/use-admin-user-selection";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminFinancasPage() {
  const {
    users,
    selectedUserId,
    selectedUser,
    setSelectedUserId,
    isInitialLoading,
    initialLoadError,
    invalidUrlUserMessage,
    isSelectionReady,
  } = useAdminUserSelection();
  const selectedUserMonthStartDay = selectedUser?.monthStartDay;

  const financesHooks = useAdminFinancesHooks(
    selectedUserId,
    selectedUserMonthStartDay
  );

  return (
    <Layout showTellerButton={false}>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            📊 Dashboard admin
          </h1>
          <p className="text-sm text-muted-foreground">
            Selecione um usuário para visualizar o painel financeiro com os
            dados consolidados.
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <span className="text-sm font-medium">Usuário</span>
            {isInitialLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : initialLoadError ? (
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
            {invalidUrlUserMessage ? (
              <p className="text-sm text-destructive">
                {invalidUrlUserMessage}
              </p>
            ) : null}
          </div>
        </div>
        {selectedUserId && isSelectionReady && selectedUser ? (
          <FinancesView hooks={financesHooks} />
        ) : null}
      </div>
    </Layout>
  );
}
