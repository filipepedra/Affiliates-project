"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { RefreshCw, CheckCircle2, Clock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { syncAllAccounts, api, SyncAllAccountsResponse } from "@/lib/api";
import { Progress } from "@/components/ui/progress";

interface SyncStatus {
  isProcessing: boolean;
  uncategorizedCount: number;
  usersWithUncategorized: number;
}

const MAX_POLLING_ATTEMPTS = 200; // 200 * 3s = 10 minutos máximo

export default function SyncAllPage() {
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const [categorizationInProgress, setCategorizationInProgress] = useState(false);
  const [categorizationStatus, setCategorizationStatus] = useState<SyncStatus | null>(null);
  const [syncResult, setSyncResult] = useState<SyncAllAccountsResponse | null>(null);

  // Polling para verificar status de categorização
  useEffect(() => {
    if (!categorizationInProgress) return;

    let attempts = 0; // Variável local para contar tentativas
    let intervalId: NodeJS.Timeout | null = null;

    const pollStatus = async () => {
      try {
        // Verificar timeout
        if (attempts >= MAX_POLLING_ATTEMPTS) {
          setCategorizationInProgress(false);
          if (intervalId) clearInterval(intervalId);
          toast({
            title: "⚠️ Timeout de categorização",
            description: "A categorização está demorando mais que o esperado (>10 minutos). Verifique o dashboard do Inngest.",
            variant: "destructive",
          });
          return;
        }

        const response = await api.get<SyncStatus>(
          "/admin/sync-status"
        );
        setCategorizationStatus(response.data);

        // Parar polling quando não houver mais transações
        if (!response.data.isProcessing) {
          setCategorizationInProgress(false);
          if (intervalId) clearInterval(intervalId);
          toast({
            title: "✅ Categorização concluída!",
            description: "Todas as transações foram categorizadas.",
            variant: "default",
          });
        } else {
          attempts++; // Incrementar contador local
        }
      } catch (error) {
        console.error("Erro ao verificar status de categorização:", error);
        setCategorizationInProgress(false);
        if (intervalId) clearInterval(intervalId);
      }
    };

    pollStatus(); // Primeira chamada imediata
    intervalId = setInterval(pollStatus, 3000); // Poll a cada 3s

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [categorizationInProgress, toast]);

  const handleSyncAllAccounts = async () => {
    try {
      setSyncing(true);
      const response = await syncAllAccounts();

      if (response.status === "completed") {
        setSyncResult(response);
        const accountSummary = `${response.accounts.successful}/${response.accounts.total} contas`;
        const creditCardSummary = `${response.creditCards.successful}/${response.creditCards.total} cartões`;
        const unifiedSummary = `${response.unifiedTransactions?.totalTransactions ?? 0} transações unificadas processadas`;
        const categorizationQueued = response.unifiedTransactions?.categorizationQueued ?? 0;
        
        const unifiedUsersProcessed = response.unifiedTransactions?.usersProcessed ?? 0;
        const unifiedUsersFailed = response.unifiedTransactions?.usersFailed ?? 0;
        const unifiedUsersSummary = unifiedUsersFailed > 0
          ? `${unifiedUsersProcessed} usuários processados com sucesso, ${unifiedUsersFailed} falharam`
          : `${unifiedUsersProcessed} usuários processados com sucesso`;

        toast({
          title: "✅ Sincronização de contas concluída",
          description: `${accountSummary}, ${creditCardSummary}, ${unifiedSummary}. ${unifiedUsersSummary}.`,
        });

        // Se há transações para categorizar, iniciar polling
        if (categorizationQueued > 0) {
          setCategorizationInProgress(true);
          setCategorizationStatus({
            isProcessing: true,
            uncategorizedCount: response.unifiedTransactions?.totalTransactions ?? 0,
            usersWithUncategorized: categorizationQueued,
          });
        }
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

            {categorizationInProgress && categorizationStatus && (
              <Card className="border-blue-200 bg-blue-50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Clock className="w-5 h-5 text-blue-600" />
                    Categorização em andamento...
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Transações a categorizar</span>
                      <span className="font-semibold">
                        {categorizationStatus.uncategorizedCount} transações
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>Usuários com categorização em andamento</span>
                      <span className="font-semibold">
                        {categorizationStatus.usersWithUncategorized}
                      </span>
                    </div>
                  </div>
                  
                  <div className="text-center">
                    <p className="text-xs text-blue-600">
                      Aguardando conclusão da categorização...
                    </p>
                    <div className="mt-2 flex justify-center">
                      <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {!syncing && !categorizationInProgress && syncResult && (
              <Card className="border-green-200 bg-green-50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                    Sincronização concluída com sucesso!
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span>Contas sincronizadas:</span>
                      <span className="font-semibold">
                        {syncResult.accounts.successful}/{syncResult.accounts.total}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Cartões sincronizados:</span>
                      <span className="font-semibold">
                        {syncResult.creditCards.successful}/{syncResult.creditCards.total}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Transações unificadas:</span>
                      <span className="font-semibold">
                        {syncResult.unifiedTransactions?.totalTransactions ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Transações novas inseridas:</span>
                      <span className="font-semibold">
                        {syncResult.unifiedTransactions?.newTransactionsInserted ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Usuários processados:</span>
                      <span className="font-semibold">
                        {syncResult.unifiedTransactions?.usersProcessed ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Transações categorizadas:</span>
                      <span className="font-semibold text-green-600">
                        {syncResult.unifiedTransactions?.categorizedCount ?? 0} transações
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Jobs de categorização enfileirados:</span>
                      <span className="font-semibold">
                        {syncResult.unifiedTransactions?.categorizationQueued ?? 0}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
