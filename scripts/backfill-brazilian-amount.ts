import { prisma } from "@/lib/prisma";

async function main() {
  console.log(
    "🔄 Starting backfill of brazilianAmount in UnifiedTransactions..."
  );
  const batchSize = 500;
  let lastCursor: { createdAt: Date; transactionId: string } | undefined;
  let lastAccountCursor: { createdAt: Date; transactionId: string } | undefined;
  let totalUpdated = 0;
  let totalAccountUpdated = 0;
  let hasMoreCreditCardTransactions = true;

  while (hasMoreCreditCardTransactions) {
    const transactions = await prisma.creditCardTransaction.findMany({
      where: lastCursor
        ? {
            OR: [
              { createdAt: { gt: lastCursor.createdAt } },
              {
                createdAt: lastCursor.createdAt,
                transactionId: { gt: lastCursor.transactionId },
              },
            ],
          }
        : undefined,
      orderBy: [{ createdAt: "asc" }, { transactionId: "asc" }],
      take: batchSize,
      select: {
        transactionId: true,
        brazilianAmount: true,
        createdAt: true,
        userId: true,
        creditCardAccountId: true,
      },
    });

    if (transactions.length === 0) {
      hasMoreCreditCardTransactions = false;
      continue;
    }

    for (const tx of transactions) {
      const updated = await prisma.unifiedTransactions.updateMany({
        where: {
          userId: tx.userId,
          sourceType: "credit_card",
          accountId: tx.creditCardAccountId,
          transactionId: tx.transactionId,
        },
        data: {
          brazilianAmount: tx.brazilianAmount,
          amountAbs: Math.abs(tx.brazilianAmount ?? 0),
        },
      });

      totalUpdated += updated.count;
    }

    const last = transactions[transactions.length - 1];
    lastCursor = last
      ? { createdAt: last.createdAt, transactionId: last.transactionId }
      : undefined;
  }

  // Backfill account transactions (already in BRL)
  let hasMoreAccountTransactions = true;

  while (hasMoreAccountTransactions) {
    const accountTransactions = await prisma.transaction.findMany({
      where: lastAccountCursor
        ? {
            OR: [
              { createdAt: { gt: lastAccountCursor.createdAt } },
              {
                createdAt: lastAccountCursor.createdAt,
                transactionId: { gt: lastAccountCursor.transactionId },
              },
            ],
          }
        : undefined,
      orderBy: [{ createdAt: "asc" }, { transactionId: "asc" }],
      take: batchSize,
      select: {
        transactionId: true,
        amount: true,
        createdAt: true,
        accountDbId: true,
      },
    });

    if (accountTransactions.length === 0) {
      hasMoreAccountTransactions = false;
      continue;
    }

    for (const tx of accountTransactions) {
      const updated = await prisma.unifiedTransactions.updateMany({
        where: {
          sourceType: "account",
          accountDbId: tx.accountDbId,
          transactionId: tx.transactionId,
        },
        data: {
          brazilianAmount: tx.amount,
          amountAbs: Math.abs(tx.amount ?? 0),
        },
      });

      totalAccountUpdated += updated.count;
    }

    const last = accountTransactions[accountTransactions.length - 1];
    lastAccountCursor = last
      ? { createdAt: last.createdAt, transactionId: last.transactionId }
      : undefined;
  }

  console.log(
    `✅ Backfill concluído. Cartão: ${totalUpdated} linhas, Conta: ${totalAccountUpdated} linhas atualizadas com brazilianAmount.`
  );
}

main()
  .catch(error => {
    console.error("❌ Error during backfill:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
