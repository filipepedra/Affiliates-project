import { prisma } from "./prisma";
import {
  processBillPayments,
  type BillPaymentProviderScope,
  type UnifiedTransaction as BillPaymentTransaction,
} from "./bill-payment-identifier";
import { processInvestments } from "./investment-identifier";
import { categorizeTransactionsBatch } from "./transactions/categorization/transaction-categorization-with-cache";
import { normalizeCategoryForStorage } from "./categories/category-display";
import {
  transformAccountTransaction,
  transformCreditCardTransaction,
} from "./transactions/unified-transactions/unified-transactions";
import { isItauProvider } from "@/open-finance/credit-card-transaction-dedupe";

/**
 * Função principal para sincronizar transações unificadas
 */
export async function syncUnifiedTransactions() {
  console.log("🔄 Starting unified transaction sync...");

  try {
    // 1. Buscar todas as transações de conta
    console.log("📥 Fetching account transactions...");
    const accountTransactions = await prisma.transaction.findMany({
      include: {
        account: {
          include: {
            userAccesses: {
              include: {
                user: {
                  select: {
                    cpf: true,
                    name: true,
                  },
                },
                consent: {
                  select: {
                    organizationName: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    // 2. Buscar todas as transações de cartão de crédito
    console.log("💳 Fetching credit card transactions...");
    const creditCardTransactions = await prisma.creditCardTransaction.findMany({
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
      `📊 Encontradas ${accountTransactions.length} transações de conta`
    );
    console.log(
      `💳 Encontradas ${creditCardTransactions.length} transações de cartão`
    );

    // 3. Transformar dados
    console.log("🔄 Transformando dados...");
    const unifiedTransactions = [
      ...accountTransactions.flatMap(tx =>
        tx.account.userAccesses.map(accountAccess =>
          transformAccountTransaction({
            ...tx,
            userId: accountAccess.userId,
            user: accountAccess.user,
            account: {
              organizationName: accountAccess.consent.organizationName ?? null,
            },
          })
        )
      ),
      ...creditCardTransactions
        .filter(tx => tx.userId)
        .map(transformCreditCardTransaction),
    ];

    // 4. Identificar pagamentos de fatura
    console.log("💳 Identificando pagamentos de fatura...");
    const providerScopeByTransactionId = buildProviderScopeByTransactionId(
      unifiedTransactions as BillPaymentTransaction[]
    );
    const itauBillPaymentsBefore = countProviderScopedBillPayments(
      unifiedTransactions as BillPaymentTransaction[],
      providerScopeByTransactionId
    );
    const transactionsWithBillPayments = processBillPayments(
      unifiedTransactions as BillPaymentTransaction[],
      { providerScopeByTransactionId }
    );
    const itauBillPaymentsAfter = countProviderScopedBillPayments(
      transactionsWithBillPayments,
      providerScopeByTransactionId
    );
    const itauBillPaymentsMarked =
      itauBillPaymentsAfter - itauBillPaymentsBefore;
    if (itauBillPaymentsMarked > 0) {
      console.log("bill_payment_detection_itau_candidates_marked", {
        domain: "bill_payment_detection",
        provider_scope: "itau",
        stage: "sync",
        count: itauBillPaymentsMarked,
      });
    }

    // Contar quantos pagamentos de fatura foram identificados
    const identifiedBillPaymentCount = transactionsWithBillPayments.filter(
      tx => tx.isBillPayment
    ).length;
    console.log(
      `📊 Identificados ${identifiedBillPaymentCount} pagamentos de fatura`
    );

    // 5. Identificar investimentos
    console.log("💰 Identificando investimentos...");
    const processedTransactions = processInvestments(
      transactionsWithBillPayments
    );

    // Contar quantos investimentos foram identificados
    const identifiedInvestmentCount = processedTransactions.filter(
      tx => tx.isInvestment
    ).length;
    console.log(`📊 Identificados ${identifiedInvestmentCount} investimentos`);

    // 6. Categorizar transações (modo verbose para ver progresso)
    const categorizationResult = await categorizeTransactionsBatch(
      processedTransactions,
      { verbose: true } // Modo detalhado para script manual
    );

    // Adicionar categorias às transações
    const transactionsWithCategory = processedTransactions.map(tx => ({
      ...tx,
      category:
        categorizeByStorage(
          categorizationResult.categoryMap.get(tx.transactionId)
        ) ?? null,
    }));

    // 7-8. Limpar tabela existente e inserir os dados unificados de forma atômica
    // para evitar deixar a tabela vazia caso o processo seja interrompido no meio.
    await prisma.$transaction(async tx => {
      console.log("🗑️ Limpando tabela existente...");
      await tx.unifiedTransactions.deleteMany({});

      console.log("💾 Inserting unified transactions...");

      // Inserir em lotes para evitar problemas de memória
      const batchSize = 1000;
      for (let i = 0; i < transactionsWithCategory.length; i += batchSize) {
        const batch = transactionsWithCategory.slice(i, i + batchSize);
        await tx.unifiedTransactions.createMany({
          data: batch,
          skipDuplicates: true,
        });
        console.log(
          `📦 Inserido lote ${Math.floor(i / batchSize) + 1}/${Math.ceil(transactionsWithCategory.length / batchSize)}`
        );
      }
    });

    console.log(
      `✅ Sincronização concluída! ${transactionsWithCategory.length} transações processadas`
    );

    // 6. Estatísticas
    const stats = await prisma.unifiedTransactions.groupBy({
      by: ["sourceType"],
      _count: {
        id: true,
      },
    });

    // Estatísticas de pagamentos de fatura usando query direta
    const billPaymentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isBillPayment" = true
    `) as [{ count: bigint }];
    const nonBillPaymentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isBillPayment" = false
    `) as [{ count: bigint }];

    // Estatísticas de investimentos usando query direta
    const investmentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isInvestment" = true
    `) as [{ count: bigint }];
    const nonInvestmentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isInvestment" = false
    `) as [{ count: bigint }];

    console.log("📈 Stats:");
    stats.forEach(stat => {
      console.log(`  ${stat.sourceType}: ${stat._count.id} transactions`);
    });

    console.log("💳 Pagamentos de fatura:");
    console.log(`  Yes: ${Number(billPaymentCount[0].count)} transactions`);
    console.log(`  No: ${Number(nonBillPaymentCount[0].count)} transactions`);

    console.log("💰 Investimentos:");
    console.log(`  Yes: ${Number(investmentCount[0].count)} transactions`);
    console.log(`  No: ${Number(nonInvestmentCount[0].count)} transactions`);

    // Estatísticas de sameHolder usando query direta
    const sameHolderCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "sameHolder" = true
    `) as [{ count: bigint }];
    const notSameHolderCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "sameHolder" = false
    `) as [{ count: bigint }];

    console.log("👥 sameHolder transactions:");
    console.log(`  Yes: ${Number(sameHolderCount[0].count)} transactions`);
    console.log(`  No: ${Number(notSameHolderCount[0].count)} transactions`);

    // Estatísticas de categorização usando query direta
    const categorizedCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "category" IS NOT NULL
    `) as [{ count: bigint }];
    const notCategorizedCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "category" IS NULL
    `) as [{ count: bigint }];

    console.log("🏷️ Categorization:");
    console.log(
      `  Categorizadas: ${Number(categorizedCount[0].count)} transações`
    );
    console.log(
      `  Não categorizadas: ${Number(notCategorizedCount[0].count)} transações`
    );
  } catch (error) {
    console.error("❌ Error during sync:", error);
    throw error;
  }
}

function categorizeByStorage(
  category: string | null | undefined
): string | null {
  if (!category) {
    return null;
  }

  return normalizeCategoryForStorage(category);
}

function buildProviderScopeByTransactionId(
  transactions: BillPaymentTransaction[]
): Map<string, BillPaymentProviderScope> {
  return new Map(
    transactions.map(transaction => [
      transaction.transactionId,
      isItauProvider(transaction.bankName) ? "itau" : "other",
    ])
  );
}

function countProviderScopedBillPayments(
  transactions: BillPaymentTransaction[],
  providerScopeByTransactionId: Map<string, BillPaymentProviderScope>
) {
  return transactions.filter(
    transaction =>
      providerScopeByTransactionId.get(transaction.transactionId) === "itau" &&
      transaction.isBillPayment
  ).length;
}
