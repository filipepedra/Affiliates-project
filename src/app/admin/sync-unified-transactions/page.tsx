"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { RefreshCw, CheckCircle, AlertCircle, Clock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { syncUnifiedTransactions } from "@/lib/api";
import { Progress } from "@/components/ui/progress";

interface SyncStatus {
  stage: string;
  progress: number;
  message: string;
  isComplete: boolean;
  isError: boolean;
}

export default function SyncUnifiedTransactionsPage() {
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    stage: "idle",
    progress: 0,
    message: "Pronto para iniciar",
    isComplete: false,
    isError: false,
  });

  // Simular progresso baseado nos estágios do script
  const updateProgress = (stage: string, message: string) => {
    let progress = 0;

    switch (stage) {
      case "fetching_accounts":
        progress = 10;
        break;
      case "fetching_credit_cards":
        progress = 20;
        break;
      case "transforming_data":
        progress = 30;
        break;
      case "identifying_bill_payments":
        progress = 40;
        break;
      case "identifying_investments":
        progress = 50;
        break;
      case "categorizing_transactions":
        progress = 70;
        break;
      case "cleaning_database":
        progress = 80;
        break;
      case "inserting_data":
        progress = 90;
        break;
      case "completed":
        progress = 100;
        break;
      case "error":
        progress = 0;
        break;
    }

    setSyncStatus({
      stage,
      progress,
      message,
      isComplete: stage === "completed",
      isError: stage === "error",
    });
  };

  const handleSyncUnifiedTransactions = async () => {
    try {
      setSyncing(true);
      setSyncStatus({
        stage: "starting",
        progress: 0,
        message: "Iniciando sincronização...",
        isComplete: false,
        isError: false,
      });

      // Simular os estágios do script
      const stages = [
        {
          stage: "fetching_accounts",
          message: "Buscando transações de conta...",
        },
        {
          stage: "fetching_credit_cards",
          message: "Buscando transações de cartão de crédito...",
        },
        { stage: "transforming_data", message: "Transformando dados..." },
        {
          stage: "identifying_bill_payments",
          message: "Identificando pagamentos de fatura...",
        },
        {
          stage: "identifying_investments",
          message: "Identificando investimentos...",
        },
        {
          stage: "categorizing_transactions",
          message: "Categorizando transações...",
        },
        { stage: "cleaning_database", message: "Limpando tabela existente..." },
        {
          stage: "inserting_data",
          message: "Inserindo transações unificadas...",
        },
      ];

      // Simular progresso gradual
      for (const stage of stages) {
        updateProgress(stage.stage, stage.message);
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 segundos por estágio
      }

      // Fazer a chamada real da API
      updateProgress("processing", "Processando dados no servidor...");
      const response = await syncUnifiedTransactions();

      if (response.status === "success") {
        updateProgress("completed", "Sincronização concluída com sucesso!");

        toast({
          title: "✅ Sincronização Concluída!",
          description: response.message,
          duration: 10000, // 10 segundos para dar tempo de ler
        });

        // Aviso sonoro e visual adicional
        setTimeout(() => {
          toast({
            title: "🎉 Processo Finalizado!",
            description:
              "A sincronização de transações unificadas foi concluída com sucesso.",
            duration: 15000,
          });
        }, 2000);
      } else {
        updateProgress("error", "Erro na sincronização");

        toast({
          title: "❌ Erro na Sincronização",
          description: response.message,
          variant: "destructive",
          duration: 10000,
        });
      }
    } catch (error) {
      console.error(error);
      updateProgress("error", "Erro desconhecido");

      toast({
        title: "❌ Erro na Sincronização",
        description:
          error instanceof Error ? error.message : "Erro desconhecido",
        variant: "destructive",
        duration: 10000,
      });
    } finally {
      setSyncing(false);
    }
  };

  const getStatusIcon = () => {
    if (syncStatus.isError) {
      return <AlertCircle className="w-6 h-6 text-red-500" />;
    }
    if (syncStatus.isComplete) {
      return <CheckCircle className="w-6 h-6 text-green-500" />;
    }
    if (syncing) {
      return <RefreshCw className="w-6 h-6 text-blue-500 animate-spin" />;
    }
    return <Clock className="w-6 h-6 text-gray-500" />;
  };

  const getStatusColor = () => {
    if (syncStatus.isError) return "border-red-200 bg-red-50";
    if (syncStatus.isComplete) return "border-green-200 bg-green-50";
    if (syncing) return "border-blue-200 bg-blue-50";
    return "border-gray-200 bg-gray-50";
  };

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header */}
        <div className="space-y-4">
          <div className="text-center">
            <h1 className="text-4xl font-bold">
              🔗 Criação unifiedTransactions
            </h1>
            <p className="text-lg text-gray-600">
              Unifica, processa e categoriza todas as transações de contas e
              cartões de crédito
            </p>
          </div>
        </div>

        {/* Status Card */}
        <Card className={`${getStatusColor()} transition-colors duration-500`}>
          <CardHeader>
            <CardTitle className="flex items-center gap-3">
              Status da Sincronização
            </CardTitle>
            <CardDescription>
              Acompanhe o progresso da criação em tempo real de
              unifiedTransactions
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium">{syncStatus.message}</span>
                <span className="text-gray-500">{syncStatus.progress}%</span>
              </div>
              <Progress value={syncStatus.progress} className="h-2" />
            </div>

            {/* Detailed Status */}
            <div className="bg-white p-4 rounded-lg border space-y-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold">Estágio:</span>
                <span className="text-sm text-gray-600 capitalize">
                  {syncStatus.stage.replace(/_/g, " ")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold">Progresso:</span>
                <span className="text-sm text-gray-600">
                  {syncStatus.progress}% concluído
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold">Status:</span>
                <span
                  className={`text-sm font-medium ${
                    syncStatus.isError
                      ? "text-red-600"
                      : syncStatus.isComplete
                        ? "text-green-600"
                        : "text-blue-600"
                  }`}
                >
                  {syncStatus.isError
                    ? "Erro"
                    : syncStatus.isComplete
                      ? "Concluído"
                      : syncing
                        ? "Em andamento"
                        : "Aguardando"}
                </span>
              </div>
            </div>

            {/* Botão de Sincronização */}
            <div className="flex justify-center pt-4">
              <Button
                onClick={handleSyncUnifiedTransactions}
                disabled={syncing}
                size="lg"
                className="bg-blue-600 hover:bg-blue-700 text-white min-w-48"
              >
                <RefreshCw
                  className={`w-5 h-5 mr-2 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? "Criando..." : "Criar unifiedTransactions"}
              </Button>
            </div>

            {/* Status Messages */}
            {syncing && (
              <div className="text-center space-y-2 mt-4">
                <p className="text-sm text-gray-600">
                  Processamento em andamento... Isso pode levar alguns minutos.
                </p>
                <p className="text-xs text-gray-500">
                  Você receberá uma notificação quando o processo for concluído.
                </p>
              </div>
            )}

            {syncStatus.isComplete && (
              <div className="text-center space-y-2 mt-4">
                <div className="inline-flex items-center gap-2 text-green-600 font-medium">
                  <CheckCircle className="w-5 h-5" />
                  Processo concluído com sucesso!
                </div>
                <p className="text-sm text-gray-600">
                  Todas as transações foram processadas e unificadas.
                </p>
              </div>
            )}

            {syncStatus.isError && (
              <div className="text-center space-y-2 mt-4">
                <div className="inline-flex items-center gap-2 text-red-600 font-medium">
                  <AlertCircle className="w-5 h-5" />
                  Erro no processo
                </div>
                <p className="text-sm text-gray-600">
                  Verifique os logs para mais detalhes sobre o erro.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
