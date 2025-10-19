"use client";

import { Layout } from "@/components/layout";
import { WelcomeBanner } from "@/components/welcome-banner";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";
import { withAuth } from "@/hoc/withAuth";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useConsents } from "@/hooks/use-consents";
import { useAccounts } from "@/hooks/use-accounts";
import { useEffect, useRef, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { useSyncTransactions } from "@/hooks/use-sync-transactions";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { useSyncCreditCardsBills } from "@/hooks/use-credit-cards-bills";
import { useSyncCreditCardTransactions } from "@/hooks/use-sync-credit-card-transactions";
import { useToast } from "@/hooks/use-toast";
import { syncUnifiedTransactions } from "@/lib/api";

function DashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { user, isFetched, isLoading } = useCurrentUser();
  const { consents, approvedConsents, isLoadingConsents } = useConsents();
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
  const hasSyncedAccounts = useRef(false);
  const hasSyncedCreditCards = useRef(false);
  const hasSyncedAccountTransactions = useRef(false);
  const hasSyncedCreditCardTransactions = useRef(false);
  const hasSyncedUnifiedTransactions = useRef(false);
  const [animatedProgress, setAnimatedProgress] = useState(0);
  const [showProgressBar, setShowProgressBar] = useState(false);

  // Calculate sync progress with 3 stages
  const isAccountsSyncing = isSyncingAccounts;
  const isCreditCardsSyncing =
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
    if (isAccountsSyncing || isCreditCardsSyncing || isCategorizingSyncing) {
      setShowProgressBar(true);
    }
  }, [isAccountsSyncing, isCreditCardsSyncing, isCategorizingSyncing]);

  // Hide progress bar 2 seconds after sync completes
  useEffect(() => {
    if (isSyncComplete && showProgressBar) {
      const timer = setTimeout(() => {
        setShowProgressBar(false);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isSyncComplete, showProgressBar]);

  // Calculate target progress based on current stage
  let targetProgress = 0;
  let progressLabel = "";

  if (isAccountsSyncing) {
    // Stage 1: Accounts syncing (0-25%)
    targetProgress = 25;
    progressLabel = "Sincronizando contas...";
  } else if (isCreditCardsSyncing) {
    // Stage 2: Credit cards syncing (25-50%)
    targetProgress = 50;
    progressLabel = "Sincronizando cartões...";
  } else if (isCategorizingSyncing) {
    // Stage 3: Categorizing transactions (50-100%)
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

  // Sync accounts & transactions when consents are fetched and approved
  useEffect(() => {
    const syncUserAccounts = async () => {
      if (
        approvedConsents &&
        approvedConsents.length > 0 &&
        !hasSyncedAccounts.current
      ) {
        hasSyncedAccounts.current = true;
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
      }
    };

    syncUserAccounts();
  }, [
    approvedConsents,
    sync1YearTransactions,
    syncAccountsAsync,
    syncTransactions,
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
      if (
        approvedConsents &&
        approvedConsents.length > 0 &&
        !hasSyncedCreditCards.current
      ) {
        hasSyncedCreditCards.current = true;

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
      }
    };

    syncUserCreditCardAccounts();
  }, [
    approvedConsents,
    sync1YearCreditCardTransactions,
    syncBillsAsync,
    syncCreditCardTransactions,
    syncCreditCardsAsync,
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
          console.log("🔄 Sincronizando transações unificadas...");
          const result = await syncUnifiedTransactions();
          if (result.success && result.data) {
            console.log(
              `✅ Transações unificadas sincronizadas com sucesso! ${result.data.totalProcessed} transações processadas`
            );
          } else {
            console.error(
              "❌ Erro ao sincronizar transações unificadas:",
              result.error
            );
          }
        } catch (error) {
          console.error("❌ Erro ao sincronizar transações unificadas:", error);
          // Não bloqueia a UI - transações serão sincronizadas na próxima vez
        }
      }
    };

    syncUnified();
  }, [
    user?.id,
    hasSyncedAccountTransactions,
    hasSyncedCreditCardTransactions,
    creditCards,
  ]);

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
              <p className="text-sm text-muted-foreground">{progressLabel}</p>
            </div>
            <Progress value={animatedProgress} className="w-full" />
          </div>
        )}
        <div className="flex-1">
          <BankAccountsOverview />
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(DashboardPage);
