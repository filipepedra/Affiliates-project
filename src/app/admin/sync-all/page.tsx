"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { RefreshCw, CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { syncAllAccounts, api, SyncAllAccountsResponse } from "@/lib/api";

const MAX_POLLING_ATTEMPTS = 200; // 200 * 3s = 10 minutos máximo
const POLLING_INTERVAL_MS = 3000;
const ACTIVE_ADMIN_RUN_STORAGE_KEY = "admin-sync-all-active-run";

type AdminSyncRun = {
  runId: string;
  jobIds: string[];
};

type AdminSyncStatusResponse = {
  runId: string | null;
  isProcessing: boolean;
  sync: {
    totalJobs: number;
    finishedJobs: number;
    runningJobs: number;
    failedJobs: number;
    progressPct: number;
  };
  categorization: {
    phase: "waiting" | "running" | "done";
    totalDiscovered: number;
    remaining: number;
    progressPct: number;
  };
  updatedAt: string;
};

function loadPersistedRun(): AdminSyncRun | null {
  if (typeof window === "undefined") return null;

  try {
    const rawValue = window.localStorage.getItem(ACTIVE_ADMIN_RUN_STORAGE_KEY);
    if (!rawValue) return null;

    const parsed = JSON.parse(rawValue) as Partial<AdminSyncRun>;
    if (
      !parsed ||
      typeof parsed.runId !== "string" ||
      !Array.isArray(parsed.jobIds) ||
      parsed.jobIds.some(jobId => typeof jobId !== "string")
    ) {
      window.localStorage.removeItem(ACTIVE_ADMIN_RUN_STORAGE_KEY);
      return null;
    }

    if (parsed.jobIds.length === 0) {
      window.localStorage.removeItem(ACTIVE_ADMIN_RUN_STORAGE_KEY);
      return null;
    }

    return {
      runId: parsed.runId,
      jobIds: parsed.jobIds,
    };
  } catch {
    window.localStorage.removeItem(ACTIVE_ADMIN_RUN_STORAGE_KEY);
    return null;
  }
}

function persistRun(run: AdminSyncRun) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    ACTIVE_ADMIN_RUN_STORAGE_KEY,
    JSON.stringify(run)
  );
}

function clearPersistedRun() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ACTIVE_ADMIN_RUN_STORAGE_KEY);
}

export default function SyncAllPage() {
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const [activeRun, setActiveRun] = useState<AdminSyncRun | null>(null);
  const [syncStatus, setSyncStatus] = useState<AdminSyncStatusResponse | null>(
    null
  );
  const [syncResult, setSyncResult] = useState<SyncAllAccountsResponse | null>(
    null
  );
  const [lastRunFailedJobs, setLastRunFailedJobs] = useState<number>(0);

  const pollingAttemptsRef = useRef(0);
  const didNotifyCompletionRef = useRef(false);
  const syncProgressMaxRef = useRef(0);
  const categorizationProgressMaxRef = useRef(0);

  useEffect(() => {
    const persistedRun = loadPersistedRun();
    if (!persistedRun) return;
    setActiveRun(persistedRun);
  }, []);

  useEffect(() => {
    if (!activeRun) return;

    let timeoutId: NodeJS.Timeout | null = null;
    let cancelled = false;

    const scheduleNextPoll = () => {
      if (cancelled) return;
      timeoutId = setTimeout(() => {
        void pollStatus();
      }, POLLING_INTERVAL_MS);
    };

    const pollStatus = async () => {
      if (cancelled) return;

      try {
        if (pollingAttemptsRef.current >= MAX_POLLING_ATTEMPTS) {
          if (timeoutId) clearTimeout(timeoutId);
          clearPersistedRun();
          setActiveRun(null);
          setSyncStatus(null);
          toast({
            title: "⚠️ Timeout de sincronização",
            description:
              "O processamento demorou mais que o esperado (>10 minutos). Verifique o dashboard do Inngest.",
            variant: "destructive",
          });
          return;
        }

        const response = await api.post<AdminSyncStatusResponse>(
          "/admin/sync-status",
          {
            runId: activeRun.runId,
            jobIds: activeRun.jobIds,
          }
        );

        const nextStatus = response.data;
        if (cancelled) return;

        syncProgressMaxRef.current = Math.max(
          syncProgressMaxRef.current,
          nextStatus.sync.progressPct
        );

        if (nextStatus.categorization.phase !== "waiting") {
          categorizationProgressMaxRef.current = Math.max(
            categorizationProgressMaxRef.current,
            nextStatus.categorization.progressPct
          );
        }

        const normalizedStatus: AdminSyncStatusResponse = {
          ...nextStatus,
          sync: {
            ...nextStatus.sync,
            progressPct: syncProgressMaxRef.current,
          },
          categorization: {
            ...nextStatus.categorization,
            progressPct:
              nextStatus.categorization.phase === "waiting"
                ? nextStatus.categorization.progressPct
                : categorizationProgressMaxRef.current,
          },
        };

        setSyncStatus(normalizedStatus);

        if (!normalizedStatus.isProcessing) {
          if (timeoutId) clearTimeout(timeoutId);
          clearPersistedRun();
          setActiveRun(null);
          setLastRunFailedJobs(normalizedStatus.sync.failedJobs);

          if (!didNotifyCompletionRef.current) {
            didNotifyCompletionRef.current = true;
            if (normalizedStatus.sync.failedJobs > 0) {
              toast({
                title: "⚠️ Sincronização concluída com avisos",
                description: `${normalizedStatus.sync.failedJobs} job(s) falharam durante o processamento.`,
                variant: "destructive",
              });
            } else {
              toast({
                title: "✅ Sincronização concluída!",
                description:
                  "Todos os jobs do lote foram processados com sucesso.",
                variant: "default",
              });
            }
          }

          pollingAttemptsRef.current = 0;
          return;
        }

        pollingAttemptsRef.current += 1;
        scheduleNextPoll();
      } catch (error) {
        if (cancelled) return;
        console.error("Error checking admin sync status:", error);

        if (timeoutId) clearTimeout(timeoutId);
        clearPersistedRun();
        setActiveRun(null);

        toast({
          title: "Erro ao atualizar status da sincronização",
          description:
            "Não foi possível consultar o progresso atual. Tente novamente.",
          variant: "destructive",
        });
      }
    };

    void pollStatus();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [activeRun, toast]);

  const handleSyncAllAccounts = async () => {
    if (syncing || isRunActive) return;

    try {
      setSyncing(true);
      didNotifyCompletionRef.current = false;
      pollingAttemptsRef.current = 0;
      syncProgressMaxRef.current = 0;
      categorizationProgressMaxRef.current = 0;
      setLastRunFailedJobs(0);

      const response = await syncAllAccounts();
      setSyncResult(response);

      if (response.status === "completed") {
        const accounts = response.accounts ?? {
          total: 0,
          successful: 0,
          failed: 0,
        };
        const creditCards = response.creditCards ?? {
          total: 0,
          successful: 0,
          failed: 0,
        };

        toast({
          title: "✅ Lote de sincronização iniciado",
          description: `${accounts.successful}/${accounts.total} contas e ${creditCards.successful}/${creditCards.total} cartões enfileirados para processamento.`,
        });

        if (response.runId && response.jobIds.length > 0) {
          const nextRun: AdminSyncRun = {
            runId: response.runId,
            jobIds: response.jobIds,
          };
          persistRun(nextRun);
          setActiveRun(nextRun);

          setSyncStatus({
            runId: response.runId,
            isProcessing: true,
            sync: {
              totalJobs: response.usersTotal || response.jobIds.length,
              finishedJobs: 0,
              runningJobs: response.jobIds.length,
              failedJobs: 0,
              progressPct: 0,
            },
            categorization: {
              phase: "waiting",
              totalDiscovered: 0,
              remaining: 0,
              progressPct: 0,
            },
            updatedAt: new Date().toISOString(),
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

  const isRunActive = Boolean(activeRun);
  const shouldShowStatusCard = isRunActive && syncStatus;
  const isCategorizationWaiting =
    syncStatus?.categorization.phase === "waiting" || false;

  const syncLabel = useMemo(() => {
    if (!syncStatus) return "Aguardando dados...";
    return `${syncStatus.sync.finishedJobs}/${syncStatus.sync.totalJobs} jobs finalizados`;
  }, [syncStatus]);

  const categorizationLabel = useMemo(() => {
    if (!syncStatus) return "Aguardando dados...";

    if (syncStatus.categorization.phase === "waiting") {
      return "Aguardando início da categorização";
    }

    return `${syncStatus.categorization.remaining} restante(s) de ${syncStatus.categorization.totalDiscovered}`;
  }, [syncStatus]);

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-4">
          <div className="text-center">
            <h1 className="text-4xl font-bold">🔄 Sincronização Geral</h1>
            <p className="text-lg text-gray-600">
              Sincroniza contas, saldos e transações de todos os usuários
            </p>
          </div>
        </div>

        <Card className="border-green-200 bg-green-50">
          <CardHeader>
            <CardTitle>Sincronização de Todas as Contas</CardTitle>
            <CardDescription>
              Esta operação irá sincronizar contas, saldos e transações de todos
              os usuários do sistema. As transações novas serão adicionadas ao
              unifiedTransaction e categorizadas automaticamente. Pode levar
              alguns minutos para completar.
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
                <li>• Transações novas adicionadas ao unifiedTransaction</li>
                <li>• Categorização automática das transações</li>
              </ul>
            </div>

            {lastRunFailedJobs > 0 && !isRunActive && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-amber-800">
                    A última sincronização foi concluída com avisos.
                  </p>
                  <p className="text-sm text-amber-700">
                    {lastRunFailedJobs} job(s) falharam durante o processamento.
                  </p>
                </div>
              </div>
            )}

            <div className="flex justify-center">
              <Button
                onClick={handleSyncAllAccounts}
                disabled={syncing || isRunActive}
                size="lg"
                className="bg-green-600 hover:bg-green-700 text-white min-w-48"
              >
                <RefreshCw
                  className={`w-5 h-5 mr-2 ${syncing || isRunActive ? "animate-spin" : ""}`}
                />
                {syncing
                  ? "Iniciando..."
                  : isRunActive
                    ? "Sincronização em andamento"
                    : "Sincronizar"}
              </Button>
            </div>

            {shouldShowStatusCard && (
              <Card className="border-blue-200 bg-blue-50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Clock className="w-5 h-5 text-blue-600" />
                    Progresso do lote atual
                  </CardTitle>
                  <CardDescription>
                    Atualização automática a cada 3 segundos.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">Sync por usuários</span>
                      <span className="font-semibold">{syncLabel}</span>
                    </div>
                    <Progress
                      value={syncStatus.sync.progressPct}
                      className="h-2 bg-blue-100"
                    />
                    <div className="flex justify-between text-xs text-blue-700">
                      <span>{syncStatus.sync.progressPct}%</span>
                      <span>{syncStatus.sync.failedJobs} falha(s)</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">Categorização</span>
                      <span className="font-semibold">
                        {categorizationLabel}
                      </span>
                    </div>

                    {isCategorizationWaiting ? (
                      <div className="h-2 rounded-full bg-blue-100 overflow-hidden">
                        <div className="h-full w-1/3 bg-blue-500/70 animate-pulse" />
                      </div>
                    ) : (
                      <Progress
                        value={syncStatus.categorization.progressPct}
                        className="h-2 bg-blue-100"
                      />
                    )}

                    <div className="flex justify-between text-xs text-blue-700">
                      <span>
                        {isCategorizationWaiting
                          ? "Sem base suficiente para calcular progresso ainda"
                          : `${syncStatus.categorization.progressPct}%`}
                      </span>
                      <span>
                        Fase:{" "}
                        {syncStatus.categorization.phase === "waiting"
                          ? "aguardando"
                          : syncStatus.categorization.phase === "running"
                            ? "em andamento"
                            : "concluída"}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {!syncing && !isRunActive && syncResult && (
              <Card className="border-green-200 bg-green-50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                    Lote enviado com sucesso!
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span>Contas sincronizadas:</span>
                      <span className="font-semibold">
                        {syncResult.accounts?.successful ?? 0}/
                        {syncResult.accounts?.total ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Cartões sincronizados:</span>
                      <span className="font-semibold">
                        {syncResult.creditCards?.successful ?? 0}/
                        {syncResult.creditCards?.total ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Transações novas:</span>
                      <span className="font-semibold">
                        {syncResult.unifiedTransactions
                          ?.newTransactionsInserted ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Usuários processados:</span>
                      <span className="font-semibold">
                        {syncResult.unifiedTransactions?.usersProcessed ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Jobs enfileirados:</span>
                      <span className="font-semibold">
                        {syncResult.jobIds?.length ?? 0}
                      </span>
                    </div>
                  </div>

                  {lastRunFailedJobs > 0 && (
                    <div className="pt-2">
                      <Button
                        type="button"
                        onClick={handleSyncAllAccounts}
                        disabled={syncing || isRunActive}
                        variant="outline"
                        className="w-full"
                      >
                        Executar novamente
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
