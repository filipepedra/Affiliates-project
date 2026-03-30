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

/**
 * Função para sincronizar transações SEM categorização (rápido)
 * Insere transações em UnifiedTransactions com category = null
 * A categorização deve ser feita em background posteriormente
 */
export async function syncNewUnifiedTransactionsWithoutCategories(
  userId: string
) {
  console.log(
    `🔄 Iniciando sincronização (sem categorização) para usuário ${userId}...`
  );

  try {
    // 1. Buscar IDs das transações já sincronizadas para este usuário
    console.log("📋 Checking already synced transactions for user...");
    const existingTransactionIds = await prisma.unifiedTransactions.findMany({
      where: {
        userId: userId,
      },
      select: {
        transactionId: true,
        sourceType: true,
      },
    });

    // Criar sets para busca rápida
    const existingAccountTxIds = new Set(
      existingTransactionIds
        .filter(tx => tx.sourceType === "account")
        .map(tx => tx.transactionId)
    );

    const existingCreditCardTxIds = new Set(
      existingTransactionIds
        .filter(tx => tx.sourceType === "credit_card")
        .map(tx => tx.transactionId)
    );

    // 2. Buscar novas transações de conta para este usuário
    const newAccountTransactions = await prisma.transaction.findMany({
      where: {
        account: {
          userAccesses: {
            some: {
              userId,
              consent: {
                status: "AUTHORISED",
              },
            },
          },
        },
        transactionId: {
          notIn: Array.from(existingAccountTxIds),
        },
      },
      include: {
        account: {
          include: {
            userAccesses: {
              where: {
                userId,
                consent: {
                  status: "AUTHORISED",
                },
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

    // 3. Buscar novas transações de cartão para este usuário
    const newCreditCardTransactions =
      await prisma.creditCardTransaction.findMany({
        where: {
          userId: userId,
          transactionId: {
            notIn: Array.from(existingCreditCardTxIds),
          },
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

    console.log(
      `📊 ${newAccountTransactions.length} de conta, ${newCreditCardTransactions.length} de cartão`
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
        .filter((tx): tx is ReturnType<typeof transformAccountTransaction> => Boolean(tx)),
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
      `✅ ${result.count} transações inseridas (sem categoria) para usuário ${userId}`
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
    // 1. Buscar IDs das transações já sincronizadas para este usuário
    console.log("📋 Checking already synced transactions for user...");
    const existingTransactionIds = await prisma.unifiedTransactions.findMany({
      where: {
        userId: userId,
      },
      select: {
        transactionId: true,
        sourceType: true,
      },
    });

    // Criar sets para busca rápida
    const existingAccountTxIds = new Set(
      existingTransactionIds
        .filter(tx => tx.sourceType === "account")
        .map(tx => tx.transactionId)
    );

    const existingCreditCardTxIds = new Set(
      existingTransactionIds
        .filter(tx => tx.sourceType === "credit_card")
        .map(tx => tx.transactionId)
    );

    // 2. Buscar novas transações de conta para este usuário
    const newAccountTransactions = await prisma.transaction.findMany({
      where: {
        account: {
          userAccesses: {
            some: {
              userId,
              consent: {
                status: "AUTHORISED",
              },
            },
          },
        },
        transactionId: {
          notIn: Array.from(existingAccountTxIds),
        },
      },
      include: {
        account: {
          include: {
            userAccesses: {
              where: {
                userId,
                consent: {
                  status: "AUTHORISED",
                },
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

    // 3. Buscar novas transações de cartão para este usuário
    const newCreditCardTransactions =
      await prisma.creditCardTransaction.findMany({
        where: {
          userId: userId,
          transactionId: {
            notIn: Array.from(existingCreditCardTxIds),
          },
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

    console.log(
      `📊 Novas transações para usuário ${userId}: ${newAccountTransactions.length} de conta, ${newCreditCardTransactions.length} de cartão`
    );

    // Se não há novas transações, finalizar
    if (
      newAccountTransactions.length === 0 &&
      newCreditCardTransactions.length === 0
    ) {
      console.log(
        `✅ Nenhuma nova transação para sincronizar para usuário ${userId}!`
      );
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
        .filter((tx): tx is ReturnType<typeof transformAccountTransaction> => Boolean(tx)),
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
      `✅ Sincronização concluída para usuário ${userId}! ${result.count} novas transações inseridas`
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
