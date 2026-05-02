import {
  processBillPayments,
  type UnifiedTransaction as BillPaymentTransaction,
} from "./bill-payment-identifier";
import { processInvestments } from "./investment-identifier";
import { prisma } from "./prisma";
import { categorizeTransactionsBatch } from "./transactions/categorization/transaction-categorization-with-cache";
import { normalizeCategoryForStorage } from "./categories/category-display";
import {
  transformAccountTransaction,
  transformCreditCardTransaction,
} from "./transactions/unified-transactions/unified-transactions";

type AccountTransactionRow = {
  transactionId: string;
  transactionName: string;
  transactionDateTime: Date;
  amount: number;
  currency: string;
  creditDebitType: "CREDITO" | "DEBITO";
  accountId: string;
  partieCnpjCpf: string | null;
  partiePersonType: string | null;
  accessUserId: string;
  userCpf: string | null;
  userName: string | null;
  organizationName: string | null;
};

type CreditCardTransactionRow = {
  transactionId: string;
  transactionName: string;
  transactionDateTime: Date;
  billPostDate: Date | null;
  paymentType: string | null;
  otherCreditsType: string | null;
  chargeNumber: number | null;
  amount: number;
  brazilianAmount: number | null;
  currency: string;
  creditDebitType: "CREDITO" | "DEBITO";
  transactionType: string | null;
  payeeMCC: number | null;
  chargeIdentificator: number | null;
  feeType: string | null;
  userId: string;
  creditCardAccountId: string;
  organizationName: string | null;
};

async function findNewAccountTransactions(userId: string) {
  const rows = await prisma.$queryRaw<AccountTransactionRow[]>`
    SELECT
      t."transactionId",
      t."transactionName",
      t."transactionDateTime",
      t.amount,
      t.currency,
      t."creditDebitType",
      t."accountId",
      t."partieCnpjCpf",
      t."partiePersonType",
      uaa."userId" AS "accessUserId",
      u.cpf AS "userCpf",
      u.name AS "userName",
      c."organizationName"
    FROM "Transaction" t
    INNER JOIN "UserAccountAccess" uaa
      ON uaa."accountId" = t."accountId"
      AND uaa."userId" = ${userId}
    INNER JOIN "User" u
      ON u.id = uaa."userId"
    INNER JOIN "Consent" c
      ON c."consentId" = uaa."consentId"
    WHERE NOT EXISTS (
        SELECT 1
        FROM "UnifiedTransactions" ut
        WHERE ut."userId" = ${userId}
          AND ut."sourceType" = 'account'
          AND ut."transactionId" = t."transactionId"
      )
  `;

  return rows.map(row => ({
    transactionId: row.transactionId,
    transactionName: row.transactionName,
    transactionDateTime: row.transactionDateTime,
    amount: row.amount,
    currency: row.currency,
    creditDebitType: row.creditDebitType,
    accountId: row.accountId,
    partieCnpjCpf: row.partieCnpjCpf,
    partiePersonType: row.partiePersonType,
    account: {
      userAccesses: [
        {
          userId: row.accessUserId,
          user: {
            cpf: row.userCpf,
            name: row.userName,
          },
          consent: {
            organizationName: row.organizationName,
          },
        },
      ],
    },
  }));
}

async function findNewCreditCardTransactions(userId: string) {
  const rows = await prisma.$queryRaw<CreditCardTransactionRow[]>`
    SELECT
      cct."transactionId",
      cct."transactionName",
      cct."transactionDateTime",
      cct."billPostDate",
      cct."paymentType",
      cct."otherCreditsType",
      cct."chargeNumber",
      cct.amount,
      cct."brazilianAmount",
      cct.currency,
      cct."creditDebitType",
      cct."transactionType",
      cct."payeeMCC",
      cct."chargeIdentificator",
      cct."feeType",
      cct."userId",
      cct."creditCardAccountId",
      c."organizationName"
    FROM "CreditCardTransaction" cct
    INNER JOIN "CreditCard" cc
      ON cc."creditCardAccountId" = cct."creditCardAccountId"
      AND cc."userId" = cct."userId"
    INNER JOIN "Consent" c
      ON c."consentId" = cc."consentId"
    WHERE cct."userId" = ${userId}
      AND NOT EXISTS (
        SELECT 1
        FROM "UnifiedTransactions" ut
        WHERE ut."userId" = ${userId}
          AND ut."sourceType" = 'credit_card'
          AND ut."transactionId" = cct."transactionId"
      )
  `;

  return rows.map(row => ({
    transactionId: row.transactionId,
    transactionName: row.transactionName,
    transactionDateTime: row.transactionDateTime,
    billPostDate: row.billPostDate,
    paymentType: row.paymentType,
    otherCreditsType: row.otherCreditsType,
    chargeNumber: row.chargeNumber,
    amount: row.amount,
    brazilianAmount: row.brazilianAmount,
    currency: row.currency,
    creditDebitType: row.creditDebitType,
    transactionType: row.transactionType,
    payeeMCC: row.payeeMCC,
    chargeIdentificator: row.chargeIdentificator,
    feeType: row.feeType,
    userId: row.userId,
    creditCardAccountId: row.creditCardAccountId,
    creditCard: {
      consent: {
        organizationName: row.organizationName,
      },
    },
  }));
}

/**
 * Função para sincronizar transações SEM categorização (rápido)
 * Insere transações em UnifiedTransactions com category = null
 * A categorização deve ser feita em background posteriormente
 */
export async function syncNewUnifiedTransactionsWithoutCategories(
  userId: string
) {
  console.log(`🔄 Starting sync without categorization for user ${userId}...`);

  try {
    // 1. Buscar novas transações de conta/cartão por candidatos DB-side.
    const [newAccountTransactions, newCreditCardTransactions] =
      await Promise.all([
        findNewAccountTransactions(userId),
        findNewCreditCardTransactions(userId),
      ]);

    console.log(
      `📊 Found ${newAccountTransactions.length} account transactions and ${newCreditCardTransactions.length} credit card transactions`
    );

    // Se não há novas transações, finalizar
    if (
      newAccountTransactions.length === 0 &&
      newCreditCardTransactions.length === 0
    ) {
      return { totalProcessed: 0, needsCategorization: false };
    }

    // 4. Transformar e processar (bill payments, investments)
    const newUnifiedTransactions = [
      ...newAccountTransactions
        .map(tx => {
          const accountAccess = tx.account.userAccesses[0];
          if (!accountAccess) {
            return null;
          }

          return transformAccountTransaction({
            ...tx,
            userId: accountAccess.userId,
            user: accountAccess.user,
            account: {
              organizationName: accountAccess.consent.organizationName ?? null,
            },
          });
        })
        .filter((tx): tx is ReturnType<typeof transformAccountTransaction> =>
          Boolean(tx)
        ),
      ...newCreditCardTransactions
        .filter(tx => tx.userId)
        .map(transformCreditCardTransaction),
    ];

    const transactionsWithBillPayments = processBillPayments(
      newUnifiedTransactions as BillPaymentTransaction[]
    );

    const processedTransactions = processInvestments(
      transactionsWithBillPayments
    );

    // PULAR categorização - inserir com category = null
    const transactionsToInsert = processedTransactions.map(tx => ({
      ...tx,
      category: null, // Será categorizado em background
    }));

    // 5. Inserir
    const result = await prisma.unifiedTransactions.createMany({
      data: transactionsToInsert,
      skipDuplicates: true,
    });

    console.log(
      `✅ Inserted ${result.count} transactions without categories for user ${userId}`
    );

    // Contar quantas precisam de categorização
    const needsCategorization = processedTransactions.filter(
      tx => !tx.isInvestment && !tx.sameHolder && !tx.isBillPayment
    ).length;

    return {
      totalProcessed: result.count,
      needsCategorization: needsCategorization > 0,
      uncategorizedCount: needsCategorization,
    };
  } catch (error) {
    console.error("❌ Error during sync:", error);
    throw error;
  }
}

/**
 * Função para sincronizar apenas as novas transações para UnifiedTransactions
 * Identifica transações que ainda não foram sincronizadas e as processa
 * (COM categorização - mantida para compatibilidade com scripts)
 */
export async function syncNewUnifiedTransactionsForUser(userId: string) {
  console.log(`🔄 Starting sync for user ${userId}...`);

  try {
    // 1. Buscar novas transações de conta/cartão por candidatos DB-side.
    const [newAccountTransactions, newCreditCardTransactions] =
      await Promise.all([
        findNewAccountTransactions(userId),
        findNewCreditCardTransactions(userId),
      ]);

    console.log(
      `📊 Found ${newAccountTransactions.length} account transactions and ${newCreditCardTransactions.length} credit card transactions for user ${userId}`
    );

    // Se não há novas transações, finalizar
    if (
      newAccountTransactions.length === 0 &&
      newCreditCardTransactions.length === 0
    ) {
      console.log(`✅ No new transactions to sync for user ${userId}!`);
      return {
        accountTransactions: 0,
        creditCardTransactions: 0,
        totalProcessed: 0,
      };
    }

    // 4. Processar as transações (mesmo processo da função principal)
    const newUnifiedTransactions = [
      ...newAccountTransactions
        .map(tx => {
          const accountAccess = tx.account.userAccesses[0];
          if (!accountAccess) {
            return null;
          }

          return transformAccountTransaction({
            ...tx,
            userId: accountAccess.userId,
            user: accountAccess.user,
            account: {
              organizationName: accountAccess.consent.organizationName ?? null,
            },
          });
        })
        .filter((tx): tx is ReturnType<typeof transformAccountTransaction> =>
          Boolean(tx)
        ),
      ...newCreditCardTransactions
        .filter(tx => tx.userId)
        .map(transformCreditCardTransaction),
    ];

    // Aplicar processamentos
    const transactionsWithBillPayments = processBillPayments(
      newUnifiedTransactions as BillPaymentTransaction[]
    );

    const processedTransactions = processInvestments(
      transactionsWithBillPayments
    );

    const categorizationResult = await categorizeTransactionsBatch(
      processedTransactions,
      { verbose: false } // Menos verbose para usuário específico
    );

    const transactionsWithCategory = processedTransactions.map(tx => ({
      ...tx,
      category:
        normalizeStoredCategory(
          categorizationResult.categoryMap.get(tx.transactionId)
        ) ?? null,
    }));

    // 5. Inserir as novas transações
    const result = await prisma.unifiedTransactions.createMany({
      data: transactionsWithCategory,
      skipDuplicates: true,
    });

    console.log(
      `✅ Sync complete for user ${userId}! Inserted ${result.count} new transactions`
    );

    return {
      accountTransactions: newAccountTransactions.length,
      creditCardTransactions: newCreditCardTransactions.length,
      totalProcessed: result.count,
    };
  } catch (error) {
    console.error(`❌ Error during sync for user ${userId}:`, error);
    throw error;
  }
}

function normalizeStoredCategory(
  category: string | null | undefined
): string | null {
  if (!category) {
    return null;
  }

  return normalizeCategoryForStorage(category);
}
