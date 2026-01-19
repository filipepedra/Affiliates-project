import { inngest } from "../client";
import { prisma } from "@/lib/prisma";
import { categorizeTransactionsBatch } from "@/lib/transactions/categorization/transaction-categorization-with-cache";

export const categorizeUncategorizedTransactions = inngest.createFunction(
  {
    id: "categorize-uncategorized-transactions",
    name: "Categorize Uncategorized Transactions",
    retries: 3,
    concurrency: {
      limit: 2, // Processar 2 usuários simultaneamente
    },
  },
  { event: "transaction/categorize.requested" },
  async ({ event, step }) => {
    const { userId } = event.data;
    const CHUNK_SIZE = 10; // Processar menos transações por vez para evitar timeout
    const TIME_BUDGET_MS = 40000; // Guardar margem antes do limite de 60s
    const MAX_CONSECUTIVE_FAILURES = 3; // Máximo de chunks consecutivos sem categorização antes de parar

    const result = await step.run("categorize-chunk", async () => {
      // Buscar apenas CHUNK_SIZE transações sem categoria
      // Ordenar por transactionDateTime DESC para processar as mais recentes primeiro
      const uncategorized = await prisma.unifiedTransactions.findMany({
        where: {
          userId,
          category: null,
          // Pular transações que não precisam categorização
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
        orderBy: {
          transactionDateTime: "desc", // Processar transações mais recentes primeiro
        },
        take: CHUNK_SIZE, // ← Apenas 50 por vez
      });

      if (uncategorized.length === 0) {
        console.log(
          `✅ Todas as transações já foram categorizadas para usuário ${userId}`
        );
        return {
          categorized: 0,
          hasMore: false,
          remainingCount: 0,
          totalInChunk: 0,
        };
      }

      console.log(
        `🏷️ Categorizando ${uncategorized.length} transações (chunk) para usuário ${userId}...`
      );

      // Log IDs das transações sendo processadas para diagnóstico
      const transactionIds = uncategorized.map(tx => tx.transactionId);
      console.log(
        `📋 IDs das transações neste chunk: ${transactionIds.slice(0, 5).join(", ")}${transactionIds.length > 5 ? `... (+${transactionIds.length - 5} mais)` : ""}`
      );

      // Categorizar este chunk
      const categorizationResult = await categorizeTransactionsBatch(
        uncategorized,
        { verbose: true, timeBudgetMs: TIME_BUDGET_MS }
      );

      // ========== BATCH UPDATES: Agrupar por categoria e atualizar em batch ==========
      const updatesByCategory = new Map<string, string[]>();
      const uncategorizedInChunk: string[] = [];

      uncategorized.forEach(tx => {
        const category = categorizationResult.categoryMap.get(tx.transactionId);
        if (category) {
          if (!updatesByCategory.has(category)) {
            updatesByCategory.set(category, []);
          }
          updatesByCategory.get(category)!.push(tx.transactionId);
        } else {
          // Registrar transações que não foram categorizadas
          uncategorizedInChunk.push(tx.transactionId);
        }
      });

      // Processar updates em batch, limitando a simultaneidade para evitar pico de conexões
      const CATEGORY_UPDATE_CONCURRENCY = 3;
      const categories = Array.from(updatesByCategory.entries());
      let updated = 0;

      for (let i = 0; i < categories.length; i += CATEGORY_UPDATE_CONCURRENCY) {
        const batch = categories.slice(i, i + CATEGORY_UPDATE_CONCURRENCY);
        await Promise.all(
          batch.map(([category, transactionIds]) =>
            prisma.unifiedTransactions.updateMany({
              where: {
                userId,
                transactionId: { in: transactionIds },
              },
              data: { category },
            })
          )
        );
        // Atualiza o contador de forma segura após o batch ser concluído
        updated += batch.reduce((acc, [, ids]) => acc + ids.length, 0);
      }

      console.log(`✅ ${updated} transactions categorized in this chunk`);

      // Log transações que não foram categorizadas para diagnóstico
      if (uncategorizedInChunk.length > 0) {
        console.log(
          `⚠️ ${uncategorizedInChunk.length} transações não foram categorizadas neste chunk: ${uncategorizedInChunk.slice(0, 5).join(", ")}${uncategorizedInChunk.length > 5 ? `... (+${uncategorizedInChunk.length - 5} mais)` : ""}`
        );
      }
      // ==============================================================================

      // Verificar se ainda há mais transações para processar (sem usar count)
      const remaining = await prisma.unifiedTransactions.findMany({
        where: {
          userId,
          category: null,
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
        take: 1, // Só precisa saber se existe pelo menos 1
      });

      return {
        categorized: updated,
        hasMore: remaining.length > 0,
        remainingCount: remaining.length > 0 ? -1 : 0, // -1 = desconhecido (não necessário para lógica)
        totalInChunk: uncategorized.length,
      };
    });

    // Lógica melhorada de continuação com proteção contra loop infinito:
    // 1. Se não há mais transações, finalizar
    // 2. Se há mais transações E conseguimos categorizar algo, resetar contador e continuar
    // 3. Se há mais transações mas nenhuma foi categorizada:
    //    - Verificar se excedemos o limite de tentativas consecutivas
    //    - Se sim, parar para evitar loop infinito
    //    - Se não, incrementar contador e continuar
    const consecutiveFailures = event.data.consecutiveFailures || 0;

    // Função auxiliar para formatar remainingCount nos logs
    const formatRemainingCount = (count: number): string => {
      if (count === -1) {
        return "quantidade desconhecida (mas há mais transações)";
      }
      return `${count} transações`;
    };

    if (!result.hasMore) {
      console.log(`🎉 Categorization completed for user ${userId}!`);
    } else if (result.categorized > 0) {
      // Categorizamos algo, resetar contador e continuar normalmente
      console.log(
        `📤 Enfileirando próximo chunk (${formatRemainingCount(result.remainingCount)} restantes, ${result.categorized}/${result.totalInChunk} categorizadas neste chunk)...`
      );

      await step.run("enqueue-next-chunk", async () => {
        await inngest.send({
          name: "transaction/categorize.requested",
          data: {
            userId,
            consecutiveFailures: 0, // Reset contador ao ter sucesso
          },
        });
      });
    } else {
      // Nenhuma transação foi categorizada neste chunk, mas ainda há mais
      const newConsecutiveFailures = consecutiveFailures + 1;

      // Verificar se excedemos o limite de tentativas consecutivas
      if (newConsecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        console.error(
          `🛑 Parando categorização para usuário ${userId} após ${newConsecutiveFailures} chunks consecutivos sem categorização. Transações restantes: ${formatRemainingCount(result.remainingCount)}. Isso pode indicar um problema permanente (erro na LLM, dados inválidos, etc.).`
        );
        // Não re-enfileirar - parar para evitar loop infinito
        return result;
      }

      console.log(
        `⚠️ Nenhuma transação foi categorizada neste chunk para usuário ${userId}. Transações restantes: ${formatRemainingCount(result.remainingCount)}. Tentativas consecutivas sem sucesso: ${newConsecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}. Continuando...`
      );

      // Continuar processando, mas incrementar contador de falhas consecutivas
      await step.run("enqueue-next-chunk", async () => {
        await inngest.send({
          name: "transaction/categorize.requested",
          data: {
            userId,
            consecutiveFailures: newConsecutiveFailures, // Incrementar contador
          },
        });
      });
    }

    return result;
  }
);
