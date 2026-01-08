"use client";

import { Layout } from "@/components/layout";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { ConsentReauthorizationBanner } from "@/components/consent-reauth-banner";
import { withAuth } from "@/hoc/withAuth";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useConsents } from "@/hooks/use-consents";
import { useAccounts } from "@/hooks/use-accounts";
import { useEffect, useMemo, useRef, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { useSyncTransactions } from "@/hooks/use-sync-transactions";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useSyncCreditCardsBills } from "@/hooks/use-credit-cards-bills";
import { useSyncCreditCardTransactions } from "@/hooks/use-sync-credit-card-transactions";
import { useToast } from "@/hooks/use-toast";
import { syncUnifiedTransactions } from "@/lib/api";
import { useCategorizationStatus } from "@/hooks/use-categorization-status";
import { SerializedConsent } from "@/lib/serializers";
import { AccessLevel, ConsentStatus } from "@prisma/client";

function DashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { user, isFetched, isLoading } = useCurrentUser();

  // Skip syncing for admin users in development
  const shouldSkipSync = useMemo(
    () =>
      process.env.NODE_ENV === "development" &&
      user?.accessLevel === AccessLevel.ADMIN,
    [user?.accessLevel]
  );
  const { consents, isLoadingConsents, syncConsents, isSyncingConsents } =
    useConsents();

  // Memoize approvedConsents to prevent unnecessary useEffect executions
  const approvedConsents = useMemo(
    () => consents.filter(c => c.status === ConsentStatus.AUTHORISED),
    [consents]
  );
  const rejectedConsents = useMemo(() => {
    const grouped = new Map<string, SerializedConsent[]>();

    consents.forEach(consent => {
      const key =
        consent.organization.name?.trim() ||
        consent.brandId ||
        consent.clientId ||
        consent.id;
      const group = grouped.get(key) ?? [];
      group.push(consent);
      grouped.set(key, group);
    });

    const rejectedOnly: SerializedConsent[] = [];

    grouped.forEach(group => {
      if (
        group.length > 0 &&
        group.every(c => c.status === ConsentStatus.REJECTED)
      ) {
        rejectedOnly.push(...group);
      }
    });

    return rejectedOnly;
  }, [consents]);
  const bannerConsents = rejectedConsents;
  const { syncAccountsAsync, isSyncingAccounts, isLoadingAccounts } =
    useAccounts();
  const { syncCreditCardsAsync, creditCards } = useCreditCards();
  const { sync1YearTransactions, syncTransactions, completedTransactions } =
    useSyncTransactions();
  const {
    sync1YearCreditCardTransactions,
    syncCreditCardTransactions,
    completedCreditCardTransactions,
  } = useSyncCreditCardTransactions();
  const { syncBillsAsync } = useSyncCreditCardsBills();
  const hasSyncedConsents = useRef(false);
  const hasSyncedAccounts = useRef(false);
  const hasSyncedCreditCards = useRef(false);
  const hasSyncedAccountTransactions = useRef(false);
  const hasSyncedCreditCardTransactions = useRef(false);
  const hasSyncedUnifiedTransactions = useRef(false);
  const [animatedProgress, setAnimatedProgress] = useState(0);
  const [showProgressBar, setShowProgressBar] = useState(false);
  const [syncError, setSyncError] = useState<{
    stage: string;
    message: string;
    timestamp: number;
  } | null>(null);
  const [isCategorizationInProgress, setIsCategorizationInProgress] =
    useState(false);
  const { status: categorizationStatus } = useCategorizationStatus(
    isCategorizationInProgress
  );

  // Calculate sync progress with 4 stages
  const isConsentsSyncing = isSyncingConsents;
  const isAccountsSyncing =
    !isConsentsSyncing && hasSyncedConsents.current && isSyncingAccounts;
  const isCreditCardsSyncing =
    !isConsentsSyncing &&
    !isAccountsSyncing &&
    hasSyncedAccountTransactions.current &&
    !hasSyncedCreditCardTransactions.current;
  const isCategorizingSyncing =
    hasSyncedAccountTransactions.current &&
    hasSyncedCreditCardTransactions.current &&
    !hasSyncedUnifiedTransactions.current;
  const isSyncComplete = hasSyncedUnifiedTransactions.current;

  // Show progress bar when any sync is happening
  useEffect(() => {
    if (
      isConsentsSyncing ||
      isAccountsSyncing ||
      isCreditCardsSyncing ||
      isCategorizingSyncing
    ) {
      setShowProgressBar(true);
    }
  }, [
    isConsentsSyncing,
    isAccountsSyncing,
    isCreditCardsSyncing,
    isCategorizingSyncing,
  ]);

  // Hide progress bar 2 seconds after sync completes
  useEffect(() => {
    if (isSyncComplete && showProgressBar) {
      const timer = setTimeout(() => {
        setShowProgressBar(false);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isSyncComplete, showProgressBar]);

  // Detect errors in each stage
  useEffect(() => {
    // Error state is managed through setSyncError in the sync functions
  }, []);

  // Hide error message after 5 seconds
  useEffect(() => {
    if (syncError) {
      const timer = setTimeout(() => {
        setSyncError(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [syncError]);

  // Calculate target progress based on current stage
  let targetProgress = 0;
  let progressLabel = "";

  if (syncError) {
    // Show error state
    targetProgress = animatedProgress; // Keep current progress
    progressLabel = `❌ Erro: ${syncError.stage}`;
  } else if (isConsentsSyncing) {
    // Stage 1: Consents syncing (0-15%)
    targetProgress = 15;
    progressLabel = "Sincronizando conexões...";
  } else if (isAccountsSyncing) {
    // Stage 2: Accounts syncing (15-30%)
    targetProgress = 30;
    progressLabel = "Sincronizando contas...";
  } else if (isCreditCardsSyncing) {
    // Stage 3: Credit cards syncing (30-45%)
    targetProgress = 45;
    progressLabel = "Sincronizando cartões...";
  } else if (isCategorizingSyncing) {
    // Stage 4: Categorizing transactions (45-100%)
    targetProgress = 100;
    progressLabel = "Categorizando transações...";
  } else if (isSyncComplete) {
    // All complete
    targetProgress = 100;
    progressLabel = "✅ Sincronização completa!";
  }

  // Animate progress bar smoothly
  useEffect(() => {
    if (animatedProgress < targetProgress) {
      const timer = setTimeout(() => {
        // Increment progress, but slower as it gets closer to target
        const remaining = targetProgress - animatedProgress;
        const increment = remaining > 10 ? 2 : 1;
        setAnimatedProgress(prev => Math.min(prev + increment, targetProgress));
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [animatedProgress, targetProgress]);

  // Verificar se há parâmetros de erro na URL (redirecionamento do middleware admin)
  useEffect(() => {
    const error = searchParams.get("error");
    if (error === "access-denied") {
      toast({
        title: "Acesso Negado",
        description:
          "Você não tem permissão para acessar a área administrativa.",
        variant: "destructive",
      });
      // Limpar o parâmetro de erro da URL
      router.replace("/");
    } else if (error === "auth-error") {
      toast({
        title: "Erro de Autenticação",
        description:
          "Ocorreu um erro ao verificar suas permissões. Tente novamente.",
        variant: "destructive",
      });
      // Limpar o parâmetro de erro da URL
      router.replace("/");
    }
  }, [searchParams, toast, router]);

  // If user exists but has no CPF, redirect to welcome page
  if (isFetched && (!user || !user?.cpf)) {
    router.push("/welcome");
  }

  // Only redirect to connect bank page if user has a CPF and has no consents
  if (!!user?.cpf && !isLoadingConsents && consents?.length === 0) {
    router.push("/conectar-banco");
  }

  // Sync consents when user is loaded and has CPF
  useEffect(() => {
    if (shouldSkipSync) return;
    if (user?.cpfNumbers && !hasSyncedConsents.current) {
      hasSyncedConsents.current = true;
      syncConsents(user.cpfNumbers);
    }
  }, [user, syncConsents, shouldSkipSync]);

  // Handle consent sync errors
  useEffect(() => {
    // Note: This is a simplified check. In production, you'd want to check
    // the actual error object from useConsents hook
  }, [consents, isLoadingConsents, isConsentsSyncing]);

  // Sync accounts & transactions when consents are synced and approved
  useEffect(() => {
    const syncUserAccounts = async () => {
      if (shouldSkipSync) return;
      if (
        approvedConsents &&
        approvedConsents.length > 0 &&
        hasSyncedConsents.current &&
        !hasSyncedAccounts.current
      ) {
        hasSyncedAccounts.current = true;
        try {
          const accountsPromises = approvedConsents.map(consent =>
            syncAccountsAsync(consent.id)
          );
          const accountsResponses = await Promise.all(accountsPromises);

          accountsResponses?.forEach(res =>
            res.accounts?.forEach(account => {
              // If never synced, sync 1 year of transactions
              if (!account.lastTransactionUpdate) {
                sync1YearTransactions(account);
              } else {
                syncTransactions(account);
              }
            })
          );

          // Mark account transactions sync as completed (regardless of new transactions)
          hasSyncedAccountTransactions.current = true;
        } catch (error) {
          setSyncError({
            stage: "Sincronizando contas",
            message:
              error instanceof Error
                ? error.message
                : "Erro desconhecido ao sincronizar contas",
            timestamp: Date.now(),
          });
          hasSyncedAccounts.current = false;
        }
      }
    };

    syncUserAccounts();
  }, [
    user,
    approvedConsents,
    sync1YearTransactions,
    syncAccountsAsync,
    syncTransactions,
    shouldSkipSync,
  ]);

  // Mark when account transactions have completed syncing
  useEffect(() => {
    if (completedTransactions.size > 0) {
      hasSyncedAccountTransactions.current = true;
    }
  }, [completedTransactions.size]);

  // Sync credit cards when consents are fetched and approved
  useEffect(() => {
    const syncUserCreditCardAccounts = async () => {
      if (shouldSkipSync) return;
      if (
        approvedConsents &&
        approvedConsents.length > 0 &&
        !hasSyncedCreditCards.current
      ) {
        hasSyncedCreditCards.current = true;

        try {
          const creditCardsPromises = approvedConsents.map(consent =>
            syncCreditCardsAsync(consent.id)
          );

          const creditCardsResponses = await Promise.all(creditCardsPromises);

          const billsPromises = creditCardsResponses?.flatMap(res =>
            res.creditCards?.map(creditCard =>
              creditCard.id
                ? syncBillsAsync(creditCard.id)
                : Promise.resolve({
                    bills: [],
                    message: "Credit card has no id",
                  })
            )
          );

          await Promise.all(billsPromises);

          creditCardsResponses?.forEach(res =>
            res.creditCards?.forEach(creditCard => {
              if (!creditCard.lastTransactionUpdate) {
                sync1YearCreditCardTransactions(creditCard);
              } else {
                syncCreditCardTransactions(creditCard);
              }
            })
          );

          // Mark credit card transactions sync as completed (regardless of new transactions)
          hasSyncedCreditCardTransactions.current = true;
        } catch (error) {
          setSyncError({
            stage: "Sincronizando cartões",
            message:
              error instanceof Error
                ? error.message
                : "Erro desconhecido ao sincronizar cartões",
            timestamp: Date.now(),
          });
          hasSyncedCreditCards.current = false;
        }
      }
    };

    syncUserCreditCardAccounts();
  }, [
    user,
    approvedConsents,
    sync1YearCreditCardTransactions,
    syncBillsAsync,
    syncCreditCardTransactions,
    syncCreditCardsAsync,
    shouldSkipSync,
  ]);

  // Mark when credit card transactions have completed syncing
  useEffect(() => {
    if (completedCreditCardTransactions.size > 0) {
      hasSyncedCreditCardTransactions.current = true;
    }
  }, [completedCreditCardTransactions.size]);

  // Sync unified transactions after all required syncs are complete
  useEffect(() => {
    const syncUnified = async () => {
      if (shouldSkipSync) return;
      // Check if user has credit cards
      const userHasCreditCards = creditCards && creditCards.length > 0;

      // Determine if sync should proceed:
      // - Always require account transactions to be synced (accounts always exist)
      // - Only require credit card transactions if user has credit cards
      const canSync =
        user?.id &&
        !hasSyncedUnifiedTransactions.current &&
        hasSyncedAccountTransactions.current &&
        (!userHasCreditCards || hasSyncedCreditCardTransactions.current);

      if (canSync) {
        hasSyncedUnifiedTransactions.current = true;
        try {
          console.log("🔄 Syncing unified transactions...");
          const result = await syncUnifiedTransactions();

          if (result.success && result.data) {
            const {
              totalProcessed,
              categorizationInProgress,
              uncategorizedCount,
            } = result.data;

            console.log(`✅ ${totalProcessed} transactions processed`);

            if (categorizationInProgress) {
              setIsCategorizationInProgress(true);
              toast({
                title: "Transações sincronizadas!",
                description: `${totalProcessed} transações adicionadas. Categorizando ${uncategorizedCount} em background...`,
              });
            } else {
              toast({
                title: "Sucesso!",
                description: `${totalProcessed} transações sincronizadas.`,
                variant: "success",
              });
            }
          } else {
            console.error(
              "❌ Erro ao sincronizar transações unificadas:",
              result.error
            );
            setSyncError({
              stage: "Sincronizando transações",
              message:
                result.error ||
                "Erro ao sincronizar transações. Tente novamente mais tarde.",
              timestamp: Date.now(),
            });
          }
        } catch (error) {
          console.error("❌ Error syncing unified transactions:", error);
          setSyncError({
            stage: "Sincronizando transações",
            message:
              error instanceof Error
                ? error.message
                : "Erro desconhecido ao sincronizar transações",
            timestamp: Date.now(),
          });
        }
      }
    };

    syncUnified();
  }, [
    user,
    hasSyncedAccountTransactions,
    hasSyncedCreditCardTransactions,
    creditCards,
    toast,
    shouldSkipSync,
  ]);

  // Monitor categorization completion
  useEffect(() => {
    if (
      categorizationStatus &&
      !categorizationStatus.isProcessing &&
      isCategorizationInProgress
    ) {
      setIsCategorizationInProgress(false);
      toast({
        title: "Categorização concluída!",
        description: "Todas as transações foram categorizadas.",
        variant: "success",
      });
    }
  }, [categorizationStatus, isCategorizationInProgress, toast]);

  // Show loading state while fetching user data or while accounts are loading
  if (isLoading || isLoadingAccounts) {
    return (
      <Layout>
        <div className="space-y-6">
          <Skeleton className="h-[120px] w-full" />
          <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
            <Skeleton className="h-[200px]" />
          </div>
          <Skeleton className="h-[400px]" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="h-full flex flex-col">
        {approvedConsents?.length === 0 && <WelcomeBanner />}
        {showProgressBar && (
          <div className="space-y-3 mb-4">
            <div className="flex items-center justify-between">
              <p
                className={`text-sm font-medium ${
                  syncError ? "text-destructive" : "text-muted-foreground"
                }`}
              >
                {progressLabel}
              </p>
              {syncError && (
                <p className="text-xs text-destructive max-w-xs text-right">
                  {syncError.message}
                </p>
              )}
            </div>
            <div
              className={`rounded-full overflow-hidden ${
                syncError ? "bg-destructive/10" : "bg-muted"
              }`}
            >
              <Progress
                value={animatedProgress}
                className={`w-full h-2 ${
                  syncError ? "[&>*]:bg-destructive" : ""
                }`}
              />
            </div>
          </div>
        )}
        {bannerConsents?.length > 0 && (
          <ConsentReauthorizationBanner consents={bannerConsents} />
        )}
        <div className="flex-1">
          <BankAccountsOverview />
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(DashboardPage);
