import { prisma } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import * as Sentry from "@sentry/nextjs";
import { SyncJobStatus, SyncMode, SyncTrigger } from "@prisma/client";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import {
  syncConsentsForUser,
  syncAccountsForUser,
  syncAccountTransactions,
  syncCreditCardsForUser,
  syncCreditCardBills,
  syncCreditCardTransactions,
  SyncedAccount,
  SyncedCreditCard,
} from "@/open-finance/sync-steps";

export type SyncStep =
  | "consents"
  | "accounts"
  | "account-transactions"
  | "credit-cards"
  | "bills"
  | "card-transactions"
  | "unified"
  | "categorization-enqueued";

const STEP_PROGRESS: Record<SyncStep, number> = {
  consents: 10,
  accounts: 25,
  "account-transactions": 45,
  "credit-cards": 55,
  bills: 60,
  "card-transactions": 75,
  unified: 90,
  "categorization-enqueued": 100,
};

export interface SyncUserPipelineInput {
  jobId: string;
  userId: string;
  trigger?: SyncTrigger;
}

async function updateJob(
  jobId: string,
  data: Partial<{
    status: SyncJobStatus;
    step: SyncStep | null;
    progressPct: number;
    message: string | null;
    error: string | null;
    meta: Record<string, unknown>;
    startedAt: Date | null;
    finishedAt: Date | null;
    mode: SyncMode;
  }>
) {
  await prisma.syncJob.update({
    where: { id: jobId },
    data,
  });
}

async function withStep(jobId: string, step: SyncStep, fn: () => Promise<void>) {
  await updateJob(jobId, {
    step,
    progressPct: STEP_PROGRESS[step],
  });

  try {
    await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    Sentry.captureException(error, {
      extra: { jobId, step },
    });
    await updateJob(jobId, {
      status: SyncJobStatus.ERROR,
      error: message,
      finishedAt: new Date(),
    });
    throw error;
  }
}

export async function syncUserPipeline({
  jobId,
  userId,
  trigger = SyncTrigger.CLIENT,
}: SyncUserPipelineInput) {
  Sentry.setTag("sync.jobId", jobId);
  Sentry.setTag("sync.userId", userId);
  Sentry.setTag("sync.trigger", trigger);

  await updateJob(jobId, {
    status: SyncJobStatus.RUNNING,
    startedAt: new Date(),
    message: "Sync started",
  });

  let approvedConsents: any[] = [];
  let accounts: SyncedAccount[] = [];
  let creditCards: SyncedCreditCard[] = [];
  let observedMode: SyncMode | null = null;

  await withStep(jobId, "consents", async () => {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    const cpfNumbers = user?.cpfNumbers ?? user?.cpf?.replace(/\D/g, "");
    if (!cpfNumbers) {
      await updateJob(jobId, {
        status: SyncJobStatus.ERROR,
        error: "Usuário sem CPF cadastrado para sincronizar",
        finishedAt: new Date(),
      });
      return;
    }

    const consentsResult = await syncConsentsForUser(cpfNumbers, userId);
    approvedConsents = (consentsResult.consents as any[]).filter(
      c => c?.status === "AUTHORISED"
    );
    await updateJob(jobId, {
      message: `Consents synced: ${consentsResult.synced}`,
      meta: { consentsSynced: consentsResult.synced },
    });
  });

  await withStep(jobId, "accounts", async () => {
    const accountsResult = await syncAccountsForUser(approvedConsents, userId);
    accounts = accountsResult.accounts;
    await updateJob(jobId, {
      message: `Accounts synced: ${accountsResult.synced}`,
      meta: { accountsSynced: accountsResult.synced },
    });
  });

  await withStep(jobId, "account-transactions", async () => {
    const txResult = await syncAccountTransactions(accounts);
    observedMode = txResult.observedMode;
    if (observedMode) {
      await updateJob(jobId, { mode: observedMode });
      Sentry.setTag("sync.mode", observedMode);
    }
    await updateJob(jobId, {
      message: `Account transactions synced: ${txResult.synced}`,
      meta: {
        accountTransactionsSynced: txResult.synced,
        accountTransactionModes: txResult.modes,
      },
    });
  });

  await withStep(jobId, "credit-cards", async () => {
    const cardsResult = await syncCreditCardsForUser(approvedConsents, userId);
    creditCards = cardsResult.creditCards;
    await updateJob(jobId, {
      message: `Credit cards synced: ${cardsResult.synced}`,
      meta: { creditCardsSynced: cardsResult.synced },
    });
  });

  await withStep(jobId, "bills", async () => {
    const billsResult = await syncCreditCardBills(creditCards);
    await updateJob(jobId, {
      message: `Bills synced: ${billsResult.synced}`,
      meta: { billsSynced: billsResult.synced },
    });
  });

  await withStep(jobId, "card-transactions", async () => {
    const txResult = await syncCreditCardTransactions(creditCards);
    observedMode =
      observedMode === SyncMode.FULL || txResult.observedMode === SyncMode.FULL
        ? SyncMode.FULL
        : observedMode ?? txResult.observedMode;
    if (observedMode) {
      await updateJob(jobId, { mode: observedMode });
      Sentry.setTag("sync.mode", observedMode);
    }
    await updateJob(jobId, {
      message: `Card transactions synced: ${txResult.synced}`,
      meta: {
        creditCardTransactionsSynced: txResult.synced,
        creditCardTransactionModes: txResult.modes,
        creditCardFallbacks: txResult.fallbacks,
      },
    });
  });

  await withStep(jobId, "unified", async () => {
    await syncNewUnifiedTransactionsWithoutCategories(userId);
  });

  await withStep(jobId, "categorization-enqueued", async () => {
    await inngest.send({
      name: "transaction/categorize.requested",
      data: { userId },
    });
  });

  await updateJob(jobId, {
    status: SyncJobStatus.SUCCESS,
    progressPct: 100,
    message: "Sync completed",
    finishedAt: new Date(),
  });
}
