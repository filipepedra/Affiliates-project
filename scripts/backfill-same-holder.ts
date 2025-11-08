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
        userId: true,
      },
    });

    console.log(`📊 Total de transações encontradas: ${unifiedTransactions.length}\n`);

    if (unifiedTransactions.length === 0) {
      console.log("✅ Nenhuma transação para processar.");
      return;
    }

    let updated = 0;
    let skipped = 0;
    let errors = 0;
    let categoriesCleared = 0;
    const startTime = Date.now();

    // Processar cada transação
    for (let i = 0; i < unifiedTransactions.length; i++) {
      const unifiedTx = unifiedTransactions[i];

      try {
        // Buscar a transação original para obter dados completos
        const originalTx = await prisma.transaction.findUnique({
          where: { transactionId: unifiedTx.transactionId },
          include: {
            User: {
              select: {
                cpf: true,
                name: true,
              },
            },
          },
        });

        if (!originalTx) {
          console.warn(
            `⚠️  Transação original não encontrada: ${unifiedTx.transactionId}`
          );
          skipped++;
          continue;
        }

        // Recalcular sameHolder usando a nova lógica
        const newSameHolder = isSameHolder(
          originalTx.User?.cpf,
          originalTx.partieCnpjCpf,
          originalTx.partiePersonType,
          originalTx.User?.name,
          originalTx.transactionName
        );

        // Atualizar se mudou
        if (unifiedTx.sameHolder !== newSameHolder) {
          // Se sameHolder mudou para true, também limpar category
          // (transações sameHolder não devem ser categorizadas)
          const updateData: { sameHolder: boolean; category?: null } = {
            sameHolder: newSameHolder,
          };

          if (newSameHolder === true && unifiedTx.category !== null) {
            updateData.category = null;
            categoriesCleared++;
          }

          await prisma.unifiedTransactions.update({
            where: { id: unifiedTx.id },
            data: updateData,
          });
          updated++;

          // Log a cada 100 atualizações
          if (updated % 100 === 0) {
            console.log(`✅ Atualizadas: ${updated} | Processadas: ${i + 1}/${unifiedTransactions.length}`);
          }
        } else {
          // Mesmo que sameHolder não tenha mudado, verificar se precisa limpar category
          // (transações sameHolder=true não devem ter category)
          if (unifiedTx.sameHolder === true && unifiedTx.category !== null) {
            await prisma.unifiedTransactions.update({
              where: { id: unifiedTx.id },
              data: { category: null },
            });
            categoriesCleared++;
            updated++; // Contar como atualização também
          } else {
            skipped++;
          }
        }
      } catch (error) {
        errors++;
        console.error(
          `❌ Erro ao processar transação ${unifiedTx.transactionId}:`,
          error
        );
        // Continuar com a próxima transação
        continue;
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
    console.log(`❌ Erros: ${errors}`);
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

