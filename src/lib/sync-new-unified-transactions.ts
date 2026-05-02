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

async function findUnsyncedAccountTransactionIds(userId: string) {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT t.id
    FROM "Transaction" t
    WHERE EXISTS (
      SELECT 1
      FROM "UserAccountAccess" uaa
      WHERE uaa."accountId" = t."accountId"
        AND uaa."userId" = ${userId}
    )
      AND NOT EXISTS (
        SELECT 1
        FROM "UnifiedTransactions" ut
        WHERE ut."userId" = ${userId}
          AND ut."sourceType" = 'account'
          AND ut."transactionId" = t."transactionId"
      )
  `;

  return rows.map(row => row.id);
}

async function findUnsyncedCreditCardTransactionIds(userId: string) {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT cct.id
    FROM "CreditCardTransaction" cct
    WHERE cct."userId" = ${userId}
      AND NOT EXISTS (
        SELECT 1
        FROM "UnifiedTransactions" ut
        WHERE ut."userId" = ${userId}
          AND ut."sourceType" = 'credit_card'
          AND ut."transactionId" = cct."transactionId"
      )
  `;

  return rows.map(row => row.id);
}

async function findNewAccountTransactions(userId: string) {
  const candidateIds = await findUnsyncedAccountTransactionIds(userId);

  if (candidateIds.length === 0) {
    return [];
  }

  return prisma.transaction.findMany({
    where: {
      id: {
        in: candidateIds,
      },
      account: {
        userAccesses: {
          some: {
            userId,
          },
        },
      },
    },
    include: {
      account: {
        include: {
          userAccesses: {
            where: {
              userId,
            },
            take: 1,
            include: {
              consent: {
                select: {
                  organizationName: true,
                },
              },
              user: {
                select: {
                  cpf: true,
                  name: true,
                },
              },
            },
          },
        },
      },
    },
  });
}

async function findNewCreditCardTransactions(userId: string) {
  const candidateIds = await findUnsyncedCreditCardTransactionIds(userId);

  if (candidateIds.length === 0) {
    return [];
  }

  return prisma.creditCardTransaction.findMany({
    where: {
      id: {
        in: candidateIds,
      },
      userId: userId,
    },
    include: {
      creditCard: {
        include: {
          consent: {
            select: {
              organizationName: true,
            },
          },
        },
      },
      user: {
        select: {
          cpf: true,
        },
      },
    },
  });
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
