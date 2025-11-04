"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { RefreshCw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { syncAllAccounts } from "@/lib/api";

export default function SyncAllPage() {
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);

  const handleSyncAllAccounts = async () => {
    try {
      setSyncing(true);
      const response = await syncAllAccounts();

      if (response.status === "completed") {
        const accountSummary = `${response.accounts.successful}/${response.accounts.total} contas`;
        const creditCardSummary = `${response.creditCards.successful}/${response.creditCards.total} cartões`;
        const unifiedSummary = `${response.unifiedTransactions?.totalTransactions ?? 0} transações unificadas processadas`;
        const categorizationQueued = response.unifiedTransactions?.categorizationQueued ?? 0;
        const categorizationSummary =
          categorizationQueued > 0
            ? `Categorização em andamento para ${categorizationQueued} usuário${
                categorizationQueued === 1 ? "" : "s"
              }`
            : "Nenhuma categorização necessária";
        
        const unifiedUsersProcessed = response.unifiedTransactions?.usersProcessed ?? 0;
        const unifiedUsersFailed = response.unifiedTransactions?.usersFailed ?? 0;
        const unifiedUsersSummary = unifiedUsersFailed > 0
          ? `${unifiedUsersProcessed} usuários processados com sucesso, ${unifiedUsersFailed} falharam`
          : `${unifiedUsersProcessed} usuários processados com sucesso`;

        toast({
          title: "Sincronização concluída",
          description: `Sincronização concluída: ${accountSummary}, ${creditCardSummary}, ${unifiedSummary}. ${unifiedUsersSummary}. ${categorizationSummary}.`,
        });
      } else {
        toast({
          title: "Erro ao sincronizar todas as contas",
          description: response.message,
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error(error);
      toast({
        title: "Erro ao sincronizar todas as contas",
        description:
          error instanceof Error ? error.message : "Erro desconhecido",
        variant: "destructive",
      });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header */}
        <div className="space-y-4">
          <div className="text-center">
            <h1 className="text-4xl font-bold">🔄 Sincronização Geral</h1>
            <p className="text-lg text-gray-600">
              Sincroniza contas, saldos e transações de todos os usuários
            </p>
          </div>
        </div>

        {/* Main Card */}
        <Card className="border-green-200 bg-green-50">
          <CardHeader>
            <CardTitle>Sincronização de Todas as Contas</CardTitle>
            <CardDescription>
              Esta operação irá sincronizar contas, saldos e transações de todos
              os usuários do sistema. As transações novas serão adicionadas ao
              unifiedTransaction e categorizadas automaticamente. Pode levar alguns
              minutos para completar.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="bg-white p-4 rounded-lg border">
              <h3 className="font-semibold mb-2">O que será sincronizado:</h3>
              <ul className="space-y-1 text-sm text-gray-600">
                <li>• Contas bancárias de todos os usuários</li>
                <li>• Saldos atualizados das contas</li>
                <li>• Transações recentes</li>
                <li>• Cartões de crédito e faturas</li>
                <li>
                  • Transações novas adicionadas ao unifiedTransaction
                </li>
                <li>• Categorização automática das transações</li>
              </ul>
            </div>

            <div className="flex justify-center">
              <Button
                onClick={handleSyncAllAccounts}
                disabled={syncing}
                size="lg"
                className="bg-green-600 hover:bg-green-700 text-white min-w-48"
              >
                <RefreshCw
                  className={`w-5 h-5 mr-2 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? "Sincronizando..." : "Sincronizar"}
              </Button>
            </div>

            {syncing && (
              <div className="text-center">
                <p className="text-sm text-gray-600">
                  Sincronização em andamento... Isso pode levar alguns minutos.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
