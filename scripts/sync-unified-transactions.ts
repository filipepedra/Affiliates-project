#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import {
  processBillPayments,
  type UnifiedTransaction as BillPaymentTransaction,
} from "../src/lib/bill-payment-identifier";
import { processInvestments } from "../src/lib/investment-identifier";
import { categorizeTransactionsBatch } from "../src/lib/transactions/categorization/transaction-categorization-with-cache";
import {
  transformAccountTransaction,
  transformCreditCardTransaction,
} from "../src/lib/transactions/unified-transactions/unified-transactions";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

/**
 * Função principal para sincronizar transações unificadas
 */
async function syncUnifiedTransactions() {
  console.log("🔄 Iniciando sincronização de transações unificadas...");

  try {
    // 1. Buscar todas as transações de conta
    console.log("📥 Buscando transações de conta...");
    const accountTransactions = await prisma.transaction.findMany({
      include: {
        account: {
          include: {
            consent: {
              select: {
                organizationName: true,
              },
            },
          },
        },
        User: {
          select: {
            cpf: true,
            name: true,
          },
        },
      },
    });

    // 2. Buscar todas as transações de cartão de crédito
    console.log("💳 Buscando transações de cartão de crédito...");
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
      ...accountTransactions.map(transformAccountTransaction),
      ...creditCardTransactions.map(transformCreditCardTransaction),
    ].filter(tx => tx.userId !== null && tx.userId !== undefined);

    // 4. Identificar pagamentos de fatura
    console.log("💳 Identificando pagamentos de fatura...");
    const transactionsWithBillPayments = processBillPayments(
      unifiedTransactions as BillPaymentTransaction[]
    );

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
      category: categorizationResult.categoryMap.get(tx.transactionId) || null,
    }));

    // 7. Limpar tabela existente (para recriar)
    console.log("🗑️ Limpando tabela existente...");
    await prisma.unifiedTransactions.deleteMany({});

    // 8. Inserir dados unificados
    console.log("💾 Inserindo transações unificadas...");

    // Inserir em lotes para evitar problemas de memória
    const batchSize = 1000;
    for (let i = 0; i < transactionsWithCategory.length; i += batchSize) {
      const batch = transactionsWithCategory.slice(i, i + batchSize);
      await prisma.unifiedTransactions.createMany({
        data: batch,
        skipDuplicates: true,
      });
      console.log(
        `📦 Inserido lote ${Math.floor(i / batchSize) + 1}/${Math.ceil(transactionsWithCategory.length / batchSize)}`
      );
    }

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

    console.log("📈 Estatísticas:");
    stats.forEach(stat => {
      console.log(`  ${stat.sourceType}: ${stat._count.id} transações`);
    });

    console.log("💳 Pagamentos de fatura:");
    console.log(`  Sim: ${Number(billPaymentCount[0].count)} transações`);
    console.log(`  Não: ${Number(nonBillPaymentCount[0].count)} transações`);

    console.log("💰 Investimentos:");
    console.log(`  Sim: ${Number(investmentCount[0].count)} transações`);
    console.log(`  Não: ${Number(nonInvestmentCount[0].count)} transações`);

    // Estatísticas de sameHolder usando query direta
    const sameHolderCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "sameHolder" = true
    `) as [{ count: bigint }];
    const notSameHolderCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "sameHolder" = false
    `) as [{ count: bigint }];

    console.log("👥 Transações sameHolder:");
    console.log(`  Sim: ${Number(sameHolderCount[0].count)} transações`);
    console.log(`  Não: ${Number(notSameHolderCount[0].count)} transações`);

    // Estatísticas de categorização usando query direta
    const categorizedCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "category" IS NOT NULL
    `) as [{ count: bigint }];
    const notCategorizedCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "category" IS NULL
    `) as [{ count: bigint }];

    console.log("🏷️ Categorização:");
    console.log(
      `  Categorizadas: ${Number(categorizedCount[0].count)} transações`
    );
    console.log(
      `  Não categorizadas: ${Number(notCategorizedCount[0].count)} transações`
    );
  } catch (error) {
    console.error("❌ Erro na sincronização:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  syncUnifiedTransactions()
    .then(() => {
      console.log("🎉 Sincronização finalizada com sucesso!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Erro fatal:", error);
      process.exit(1);
    });
}

export { syncUnifiedTransactions };
