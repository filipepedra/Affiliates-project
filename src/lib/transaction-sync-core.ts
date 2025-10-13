import { isAfter } from "date-fns";
import { prisma } from "@/lib/prisma";
import { Transaction, CreditCardTransaction, Links } from "@/open-finance/api";
import { syncAndCategorizeUnifiedTransactionsForUser } from "@/lib/unified-transaction-sync";
import {
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionFeeType,
  CreditCardTransactionOtherCreditsType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
} from "@prisma/client";

export interface SyncAccountTransactionsResult {
  transactionCount: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transactions: any[];
  userId: string;
}

export interface SyncCreditCardTransactionsResult {
  transactionCount: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transactions: any[];
  userId: string;
}

/**
 * Core function to sync account transactions
 * Used by both manual sync (API routes) and cron job
 *
 * @param options Configuration for syncing transactions
 * @returns Result with transaction count and list
 */
export async function syncAccountTransactionsCore(options: {
  accountId: string;
  consentId: string;
  userId: string;
  lastTransactionUpdate?: Date | null;
  getTransactionsFn: (
    consentId: string,
    accountId: string,
    searchParams?: URLSearchParams,
    next?: string
  ) => Promise<{ data: Transaction[]; links: Links }>;
  mode?: "bulk" | "upsert";
  categorize?: boolean;
  searchParams?: URLSearchParams;
  next?: string;
}): Promise<SyncAccountTransactionsResult> {
  const {
    accountId,
    consentId,
    userId,
    lastTransactionUpdate,
    getTransactionsFn,
    mode = "upsert",
    categorize = true,
    searchParams,
    next,
  } = options;

  console.log(
    `🔄 [SyncCore] Syncing account transactions (mode: ${mode}, categorize: ${categorize})`
  );

  // 1. Fetch transactions from Open Finance API
  const transactionsData = await getTransactionsFn(
    consentId,
    accountId,
    searchParams,
    next
  );
  const transactions = transactionsData.data;

  console.log(
    `📊 [SyncCore] Fetched ${transactions.length} transactions from API`
  );

  // 2. Filter new transactions based on lastTransactionUpdate
  const newTransactions = lastTransactionUpdate
    ? transactions.filter(t =>
        isAfter(new Date(t.transactionDateTime), lastTransactionUpdate)
      )
    : transactions;

  if (newTransactions.length === 0) {
    console.log(`📭 [SyncCore] No new transactions for account ${accountId}`);
    return {
      transactionCount: 0,
      transactions: [],
      userId,
    };
  }

  console.log(
    `📝 [SyncCore] Processing ${newTransactions.length} new transactions`
  );

  // 3. Transform to database format
  const transformedTransactions = newTransactions.map(t => ({
    transactionId: t.transactionId,
    completedAuthorisedPaymentType: t.completedAuthorisedPaymentType,
    creditDebitType: t.creditDebitType,
    transactionName: t.transactionName,
    type: t.type,
    amount: parseFloat(t.transactionAmount.amount),
    currency: t.transactionAmount.currency,
    transactionDateTime: new Date(t.transactionDateTime),
    partieCnpjCpf: t.partieCnpjCpf,
    partiePersonType: t.partiePersonType,
    partieCompeCode: t.partieCompeCode,
    partieBranchCode: t.partieBranchCode,
    partieNumber: t.partieNumber,
    partieCheckDigit: t.partieCheckDigit,
    accountId,
    userId,
  }));

  // 4. Save to database (bulk or upsert based on mode)
  let savedTransactions;

  if (mode === "bulk") {
    // Bulk insert for cron (faster)
    await prisma.transaction.createMany({
      data: transformedTransactions,
      skipDuplicates: true,
    });
    savedTransactions = transformedTransactions;
    console.log(
      `✅ [SyncCore] Bulk inserted ${savedTransactions.length} transactions`
    );
  } else {
    // Individual upsert for manual sync (ensures updates)
    savedTransactions = await Promise.all(
      transformedTransactions.map(t =>
        prisma.transaction.upsert({
          where: { transactionId: t.transactionId },
          create: t,
          update: t,
        })
      )
    );
    console.log(
      `✅ [SyncCore] Upserted ${savedTransactions.length} transactions`
    );
  }

  // 5. Update account's last transaction update timestamp
  await prisma.account.update({
    where: { accountId },
    data: { lastTransactionUpdate: new Date() },
  });

  // 6. Trigger categorization if enabled
  if (categorize && savedTransactions.length > 0) {
    console.log(`🏷️  [SyncCore] Triggering categorization for user ${userId}`);
    // Run in background without waiting
    syncAndCategorizeUnifiedTransactionsForUser(userId).catch(err =>
      console.error(`❌ [SyncCore] Background categorization failed:`, err)
    );
  }

  return {
    transactionCount: savedTransactions.length,
    transactions: savedTransactions,
    userId,
  };
}

/**
 * Core function to sync credit card transactions
 * Used by both manual sync (API routes) and cron job
 *
 * @param options Configuration for syncing credit card transactions
 * @returns Result with transaction count and list
 */
export async function syncCreditCardTransactionsCore(options: {
  creditCardAccountId: string;
  consentId: string;
  userId: string;
  lastTransactionUpdate?: Date | null;
  billIds?: string[];
  getTransactionsFn: (
    consentId: string,
    creditCardAccountId: string,
    searchParams?: URLSearchParams,
    next?: string
  ) => Promise<{ data: CreditCardTransaction[]; links: Links }>;
  getBillsFn?: (
    consentId: string,
    creditCardAccountId: string
  ) => Promise<
    Array<{
      billId: string;
      dueDate: string;
      billTotalAmount: { amount: string; currency: string };
      billMinimumAmount: { amount: string; currency: string };
      isInstalment: boolean;
    }>
  >;
  mode?: "bulk" | "upsert";
  categorize?: boolean;
  searchParams?: URLSearchParams;
  next?: string;
}): Promise<SyncCreditCardTransactionsResult> {
  const {
    creditCardAccountId,
    consentId,
    userId,
    lastTransactionUpdate,
    billIds = [],
    getTransactionsFn,
    getBillsFn,
    mode = "upsert",
    categorize = true,
    searchParams,
    next,
  } = options;

  console.log(
    `🔄 [SyncCore] Syncing credit card transactions (mode: ${mode}, categorize: ${categorize})`
  );

  // 1. Sync bills first if getBillsFn is provided
  let creditCardBillsData: Array<{ billId: string; [key: string]: unknown }> =
    [];
  if (getBillsFn) {
    creditCardBillsData = await getBillsFn(consentId, creditCardAccountId);

    if (creditCardBillsData.length > 0) {
      await prisma.creditCardBill.createMany({
        data: creditCardBillsData.map(bill => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const b = bill as any;
          return {
            billId: b.billId,
            dueDate: new Date(`${b.dueDate}T00:00:00`),
            billTotalAmount: parseFloat(b.billTotalAmount.amount),
            billTotalAmountCurrency: b.billTotalAmount.currency,
            billMinimumAmount: parseFloat(b.billMinimumAmount.amount),
            billMinimumAmountCurrency: b.billMinimumAmount.currency,
            isInstalment: b.isInstalment,
            creditCardAccountId,
          };
        }),
        skipDuplicates: true,
      });
      console.log(`✅ [SyncCore] Synced ${creditCardBillsData.length} bills`);
    }
  }

  // 2. Fetch transactions from Open Finance API
  const transactionsData = await getTransactionsFn(
    consentId,
    creditCardAccountId,
    searchParams,
    next
  );
  const transactions = transactionsData.data;

  console.log(
    `📊 [SyncCore] Fetched ${transactions.length} credit card transactions from API`
  );

  // 3. Filter new transactions based on lastTransactionUpdate
  const newTransactions = lastTransactionUpdate
    ? transactions.filter(t =>
        isAfter(new Date(t.transactionDateTime), lastTransactionUpdate)
      )
    : transactions;

  if (newTransactions.length === 0) {
    console.log(
      `📭 [SyncCore] No new transactions for credit card ${creditCardAccountId}`
    );
    return {
      transactionCount: 0,
      transactions: [],
      userId,
    };
  }

  console.log(
    `📝 [SyncCore] Processing ${newTransactions.length} new credit card transactions`
  );

  // 4. Transform to database format
  const transformedTransactions = newTransactions.map(t => ({
    transactionId: t.transactionId,
    identificationNumber: t.identificationNumber,
    transactionName: t.transactionName,
    billId:
      creditCardBillsData.find(bill => bill.billId === t.billId) ||
      billIds.includes(t.billId)
        ? t.billId
        : null,
    billIdPlaceholder: t.billId || null,
    creditDebitType: t.creditDebitType as CreditCardTransactionCreditDebitType,
    transactionType: t.transactionType as CreditCardTransactionTransactionType,
    transactionalAdditionalInfo: t.transactionalAdditionalInfo || null,
    paymentType: t.paymentType as CreditCardTransactionPaymentType,
    feeType: t.feeType as CreditCardTransactionFeeType,
    feeTypeAdditionalInfo: t.feeTypeAdditionalInfo || null,
    otherCreditsType:
      t.otherCreditsType as CreditCardTransactionOtherCreditsType,
    otherCreditsAdditionalInfo: t.otherCreditsAdditionalInfo || null,
    chargeIdentificator: t.chargeIdentificator || null,
    chargeNumber: t.chargeNumber,
    brazilianAmount: parseFloat(t.brazilianAmount.amount),
    brazilianAmountCurrency: t.brazilianAmount.currency,
    amount: parseFloat(t.amount.amount),
    currency: t.amount.currency,
    transactionDateTime: new Date(t.transactionDateTime),
    billPostDate: t.billPostDate
      ? new Date(`${t.billPostDate}T00:00:00`)
      : null,
    payeeMCC: t.payeeMCC || null,
    creditCardAccountId,
    userId,
  }));

  // 5. Save to database (bulk or upsert based on mode)
  let savedTransactions;

  if (mode === "bulk") {
    // Bulk insert for cron (faster)
    await prisma.creditCardTransaction.createMany({
      data: transformedTransactions,
      skipDuplicates: true,
    });
    savedTransactions = transformedTransactions;
    console.log(
      `✅ [SyncCore] Bulk inserted ${savedTransactions.length} credit card transactions`
    );
  } else {
    // Individual upsert for manual sync (ensures updates)
    savedTransactions = await Promise.all(
      transformedTransactions.map(t =>
        prisma.creditCardTransaction.upsert({
          where: { transactionId: t.transactionId },
          create: t,
          update: t,
          include: {
            creditCard: {
              include: {
                consent: {
                  select: {
                    organizationLogo: true,
                    organizationName: true,
                  },
                },
              },
            },
          },
        })
      )
    );
    console.log(
      `✅ [SyncCore] Upserted ${savedTransactions.length} credit card transactions`
    );
  }

  // 6. Update credit card's last transaction update timestamp
  await prisma.creditCard.update({
    where: { creditCardAccountId },
    data: { lastTransactionUpdate: new Date() },
  });

  // 7. Trigger categorization if enabled
  if (categorize && savedTransactions.length > 0) {
    console.log(`🏷️  [SyncCore] Triggering categorization for user ${userId}`);
    // Run in background without waiting
    syncAndCategorizeUnifiedTransactionsForUser(userId).catch(err =>
      console.error(`❌ [SyncCore] Background categorization failed:`, err)
    );
  }

  return {
    transactionCount: savedTransactions.length,
    transactions: savedTransactions,
    userId,
  };
}
