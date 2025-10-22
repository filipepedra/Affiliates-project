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

    const result = await step.run("categorize-transactions", async () => {
      // Buscar transações sem categoria
      const uncategorized = await prisma.unifiedTransactions.findMany({
        where: {
          userId,
          category: null,
          // Pular transações que não precisam categorização
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
      });

      if (uncategorized.length === 0) {
        return { categorized: 0 };
      }

      console.log(
        `🏷️ Categorizando ${uncategorized.length} transações para usuário ${userId}...`
      );

      // Categorizar em batch
      const categorizationResult = await categorizeTransactionsBatch(
        uncategorized,
        { verbose: true }
      );

      // Atualizar em batch (usar transaction para performance)
      const updates = uncategorized.map(tx => ({
        transactionId: tx.transactionId,
        category:
          categorizationResult.categoryMap.get(tx.transactionId) || null,
      }));

      // Atualizar usando updateMany com loop (Prisma não tem bulk update direto)
      let updated = 0;
      for (const update of updates) {
        if (update.category) {
          await prisma.unifiedTransactions.updateMany({
            where: {
              userId,
              transactionId: update.transactionId,
            },
            data: {
              category: update.category,
            },
          });
          updated++;
        }
      }

      console.log(
        `✅ ${updated} transações categorizadas para usuário ${userId}`
      );

      return { categorized: updated };
    });

    return result;
  }
);
