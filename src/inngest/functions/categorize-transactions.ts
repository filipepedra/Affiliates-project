import { inngest } from "../client";
import { prisma } from "@/lib/prisma";
import { categorizeTransactionsBatch } from "@/lib/transactions/categorization/transaction-categorization-with-cache";

export const categorizeUncategorizedTransactions = inngest.createFunction(
  {
    id: "categorize-uncategorized-transactions",
    name: "Categorize Uncategorized Transactions",
    retries: 3,
  },
  { event: "transaction/categorize.requested" },
  async ({ event, step }) => {
    const { userId } = event.data;
    const CHUNK_SIZE = 50; // Processar 50 transações por vez (estimado ~15-20s, deixando margem dentro dos 60s)
    const CONCURRENT_UPDATE_LIMIT = 10; // Atualizar 10 em paralelo (seguro para pool de 17 conexões)

    const result = await step.run("categorize-chunk", async () => {
      // Buscar apenas CHUNK_SIZE transações sem categoria
      const uncategorized = await prisma.unifiedTransactions.findMany({
        where: {
          userId,
          category: null,
          // Pular transações que não precisam categorização
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
        take: CHUNK_SIZE, // ← Apenas 50 por vez
      });

      if (uncategorized.length === 0) {
        console.log(
          `✅ Todas as transações já foram categorizadas para usuário ${userId}`
        );
        return { categorized: 0, hasMore: false, remainingCount: 0 };
      }

      console.log(
        `🏷️ Categorizando ${uncategorized.length} transações (chunk) para usuário ${userId}...`
      );

      // Categorizar este chunk
      const categorizationResult = await categorizeTransactionsBatch(
        uncategorized,
        { verbose: true }
      );

      // Atualizar transações categorizadas em paralelo (em chunks de 10)
      let updated = 0;

      for (
        let i = 0;
        i < uncategorized.length;
        i += CONCURRENT_UPDATE_LIMIT
      ) {
        const updateChunk = uncategorized.slice(
          i,
          i + CONCURRENT_UPDATE_LIMIT
        );

        const updatePromises = updateChunk.map(async tx => {
          const category = categorizationResult.categoryMap.get(tx.transactionId);
          if (category) {
            await prisma.unifiedTransactions.updateMany({
              where: {
                userId,
                transactionId: tx.transactionId,
              },
              data: {
                category: category,
              },
            });
            return 1;
          }
          return 0;
        });

        const results = await Promise.all(updatePromises);
        updated += results.reduce((acc, val) => acc + val, 0);
      }

      console.log(`✅ ${updated} transações categorizadas neste chunk`);

      // Verificar se ainda há mais transações para processar
      const remainingCount = await prisma.unifiedTransactions.count({
        where: {
          userId,
          category: null,
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
      });

      return {
        categorized: updated,
        hasMore: remainingCount > 0,
        remainingCount,
      };
    });

    // Se ainda há mais transações E conseguimos categorizar algo neste chunk,
    // enfileirar novo job. Caso contrário, parar para evitar loop infinito.
    if (result.hasMore && result.categorized > 0) {
      console.log(
        `📤 Enfileirando próximo chunk (${result.remainingCount} transações restantes)...`
      );

      await step.run("enqueue-next-chunk", async () => {
        await inngest.send({
          name: "transaction/categorize.requested",
          data: { userId },
        });
      });
    } else if (!result.hasMore) {
      console.log(`🎉 Categorização completa para usuário ${userId}!`);
    } else {
      console.log(
        `⚠️ Categorização interrompida para usuário ${userId}. Nenhuma transação foi categorizada neste chunk. Transações restantes: ${result.remainingCount}`
      );
    }

    return result;
  }
);
