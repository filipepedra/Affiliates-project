import { prisma } from "@/lib/prisma";

async function main() {
  console.log("🔄 Iniciando backfill de brazilianAmount em UnifiedTransactions...");
  const batchSize = 500;
  let lastCreatedAt: Date | undefined;
  let totalUpdated = 0;

  while (true) {
    const transactions = await prisma.creditCardTransaction.findMany({
      where: lastCreatedAt ? { createdAt: { gt: lastCreatedAt } } : undefined,
      orderBy: { createdAt: "asc" },
      take: batchSize,
      select: {
        transactionId: true,
        brazilianAmount: true,
        createdAt: true,
      },
    });

    if (transactions.length === 0) {
      break;
    }

    for (const tx of transactions) {
      const updated = await prisma.unifiedTransactions.updateMany({
        where: { transactionId: tx.transactionId },
        data: {
          brazilianAmount: tx.brazilianAmount,
          amountAbs: Math.abs(tx.brazilianAmount ?? 0),
        },
      });

      totalUpdated += updated.count;
    }

    lastCreatedAt = transactions[transactions.length - 1].createdAt || undefined;
  }

  console.log(
    `✅ Backfill concluído. ${totalUpdated} linhas atualizadas com brazilianAmount.`
  );
}

main()
  .catch(error => {
    console.error("❌ Erro durante o backfill:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
