#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { isSameHolder } from "../src/lib/transactions/unified-transactions/unified-transactions";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

/**
 * Script para recalcular sameHolder em todas as transações unificadas
 * usando a nova lógica que considera padding de CPF.
 * 
 * Quando sameHolder muda de false para true, também limpa a category
 * (transações sameHolder não devem ser categorizadas).
 */
async function backfillSameHolder() {
  console.log("🔄 Iniciando recálculo de sameHolder...");
  console.log("📋 Este script recalcula sameHolder para todas as transações unificadas");
  console.log("   usando a nova lógica que lida com diferentes formatos de CPF.\n");

  try {
    // Buscar todas as transações unificadas de conta (cartão não tem partieCnpjCpf)
    console.log("📥 Buscando transações unificadas de conta...");
    const unifiedTransactions = await prisma.unifiedTransactions.findMany({
      where: {
        sourceType: "account",
      },
      select: {
        id: true,
        transactionId: true,
        sameHolder: true,
        category: true,
      },
    });

    console.log(`📊 Total de transações encontradas: ${unifiedTransactions.length}\n`);

    if (unifiedTransactions.length === 0) {
      console.log("✅ Nenhuma transação para processar.");
      return;
    }

    // Bulk fetch: Buscar todas as transações originais de uma vez
    console.log("📥 Buscando transações originais em lote...");
    const transactionIds = unifiedTransactions.map(tx => tx.transactionId);
    const originalTransactions = await prisma.transaction.findMany({
      where: {
        transactionId: { in: transactionIds },
      },
      include: {
        user: {
          select: {
            cpf: true,
            name: true,
          },
        },
      },
    });

    // Criar Map para lookup eficiente
    const originalTxMap = new Map(
      originalTransactions.map(tx => [tx.transactionId, tx])
    );

    // Verificar transações não encontradas
    const missingTransactionIds = transactionIds.filter(
      id => !originalTxMap.has(id)
    );
    if (missingTransactionIds.length > 0) {
      console.warn(
        `⚠️  ${missingTransactionIds.length} transações originais não encontradas`
      );
    }

    let updated = 0;
    let skipped = 0;
    let categoriesCleared = 0;
    const startTime = Date.now();

    // Coletar todas as atualizações para executar em batch
    const updates: Array<{
      id: string;
      data: { sameHolder: boolean; category?: null };
    }> = [];

    // Processar cada transação
    for (let i = 0; i < unifiedTransactions.length; i++) {
      const unifiedTx = unifiedTransactions[i];

      try {
        const originalTx = originalTxMap.get(unifiedTx.transactionId);

        if (!originalTx) {
          skipped++;
          continue;
        }

        // Recalcular sameHolder usando a nova lógica
        const newSameHolder = isSameHolder(
          originalTx.user?.cpf,
          originalTx.partieCnpjCpf,
          originalTx.partiePersonType,
          originalTx.user?.name,
          originalTx.transactionName
        );

        // Verificar se precisa atualizar
        const needsSameHolderUpdate = unifiedTx.sameHolder !== newSameHolder;
        // Limpar categoria apenas se a transação for sameHolder (newSameHolder = true)
        // Transações que não são sameHolder podem ter categoria
        const needsCategoryClear = newSameHolder && unifiedTx.category !== null;

        if (needsSameHolderUpdate || needsCategoryClear) {
          const updateData: { sameHolder: boolean; category?: null } = {
            sameHolder: newSameHolder,
          };

          if (needsCategoryClear) {
            updateData.category = null;
            categoriesCleared++;
          }

          updates.push({
            id: unifiedTx.id,
            data: updateData,
          });
          updated++;
        } else {
          skipped++;
        }
      } catch (error) {
        console.error(
          `❌ Erro ao processar transação ${unifiedTx.transactionId}:`,
          error
        );
        skipped++;
      }
    }

    // Executar atualizações em batches para melhor performance
    console.log(`\n💾 Executando ${updates.length} atualizações em batches...`);
    const batchSize = 1000;
    for (let i = 0; i < updates.length; i += batchSize) {
      const batch = updates.slice(i, i + batchSize);
      
      await prisma.$transaction(
        batch.map(update =>
          prisma.unifiedTransactions.update({
            where: { id: update.id },
            data: update.data,
          })
        )
      );

      // Log progresso
      if ((i + batchSize) % (batchSize * 10) === 0 || i + batchSize >= updates.length) {
        console.log(
          `✅ Processadas: ${Math.min(i + batchSize, updates.length)}/${updates.length} atualizações`
        );
      }
    }

    const endTime = Date.now();
    const duration = ((endTime - startTime) / 1000).toFixed(2);

    // Estatísticas finais
    console.log("\n" + "=".repeat(60));
    console.log("🎉 Backfill concluído!");
    console.log("=".repeat(60));
    console.log(`📊 Total processadas: ${unifiedTransactions.length}`);
    console.log(`✅ Atualizadas: ${updated}`);
    console.log(`   └─ Categorias limpas: ${categoriesCleared}`);
    console.log(`⏭️  Puladas (sem mudança): ${skipped}`);
    console.log(`⏱️  Tempo total: ${duration}s`);

    // Estatísticas de sameHolder após o backfill
    const sameHolderCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" 
      WHERE "sameHolder" = true AND "sourceType" = 'account'
    `) as [{ count: bigint }];
    const notSameHolderCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" 
      WHERE "sameHolder" = false AND "sourceType" = 'account'
    `) as [{ count: bigint }];

    console.log("\n📈 Estatísticas finais de sameHolder (apenas contas):");
    console.log(`   Sim: ${Number(sameHolderCount[0].count)} transações`);
    console.log(`   Não: ${Number(notSameHolderCount[0].count)} transações`);
  } catch (error) {
    console.error("❌ Erro fatal no backfill:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  backfillSameHolder()
    .then(() => {
      console.log("\n✅ Script finalizado com sucesso!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Erro fatal:", error);
      process.exit(1);
    });
}

export { backfillSameHolder };

