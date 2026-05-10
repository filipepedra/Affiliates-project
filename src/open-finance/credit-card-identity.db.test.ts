import { prisma } from "@/lib/prisma";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import {
  ConsentStatus,
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionTransactionType,
} from "@prisma/client";

const shouldRunDbTests =
  process.env.RUN_DB_TESTS === "true" && Boolean(process.env.DATABASE_URL);
const describeDb = shouldRunDbTests ? describe : describe.skip;

jest.setTimeout(120_000);

describeDb("credit card identity scoping DB integration", () => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const sharedCreditCardAccountId = `shared-card-${stamp}`;
  const sharedTransactionId = `shared-card-tx-${stamp}`;
  const userIds = [`user-a-${stamp}`, `user-b-${stamp}`];
  const consentIds = [`consent-a-${stamp}`, `consent-b-${stamp}`];

  afterAll(async () => {
    await prisma.unifiedTransactions.deleteMany({
      where: { transactionId: sharedTransactionId },
    });
    await prisma.creditCardTransaction.deleteMany({
      where: { transactionId: sharedTransactionId },
    });
    await prisma.creditCard.deleteMany({
      where: { creditCardAccountId: sharedCreditCardAccountId },
    });
    await prisma.consent.deleteMany({
      where: { consentId: { in: consentIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("allows duplicate provider card and transaction ids while unified projection remains user-scoped", async () => {
    await prisma.user.createMany({
      data: [
        {
          id: userIds[0],
          clerkId: `clerk-a-${stamp}`,
          email: `card-a-${stamp}@example.com`,
          cpf: `10000000001${stamp}`.replace(/\D/g, "").slice(0, 11),
        },
        {
          id: userIds[1],
          clerkId: `clerk-b-${stamp}`,
          email: `card-b-${stamp}@example.com`,
          cpf: `20000000002${stamp}`.replace(/\D/g, "").slice(0, 11),
        },
      ],
    });

    await prisma.consent.createMany({
      data: consentIds.map((consentId, index) => ({
        consentId,
        consentIdUrn: `urn:${consentId}`,
        status: ConsentStatus.AUTHORISED,
        statusUpdateDateTime: new Date(),
        userId: userIds[index],
        permissions: [],
      })),
    });

    const cards = await Promise.all(
      userIds.map((userId, index) =>
        prisma.creditCard.create({
          data: {
            creditCardAccountId: sharedCreditCardAccountId,
            consentId: consentIds[index],
            userId,
            name: `Card ${index}`,
            productType: "CREDITO",
            creditCardNetwork: "VISA",
          },
        })
      )
    );

    await Promise.all(
      cards.map((card, index) =>
        prisma.creditCardTransaction.create({
          data: {
            transactionId: sharedTransactionId,
            creditCardId: card.id,
            creditCardAccountId: card.creditCardAccountId,
            userId: userIds[index],
            identificationNumber: `pm-${index}`,
            transactionName: `Compra ${index}`,
            creditDebitType: CreditCardTransactionCreditDebitType.DEBITO,
            transactionType: CreditCardTransactionTransactionType.PAGAMENTO,
            brazilianAmount: 10 + index,
            brazilianAmountCurrency: "BRL",
            amount: 10 + index,
            currency: "BRL",
            transactionDateTime: new Date(`2026-04-0${index + 1}T12:00:00Z`),
          },
        })
      )
    );

    const persistedCards = await prisma.creditCard.findMany({
      where: { creditCardAccountId: sharedCreditCardAccountId },
      select: { id: true, userId: true },
      orderBy: { userId: "asc" },
    });
    const persistedTransactions = await prisma.creditCardTransaction.findMany({
      where: { transactionId: sharedTransactionId },
      select: { creditCardId: true, userId: true },
      orderBy: { userId: "asc" },
    });

    expect(persistedCards).toHaveLength(2);
    expect(new Set(persistedCards.map(card => card.id)).size).toBe(2);
    expect(persistedTransactions).toHaveLength(2);
    expect(new Set(persistedTransactions.map(tx => tx.creditCardId)).size).toBe(
      2
    );

    await syncNewUnifiedTransactionsWithoutCategories(userIds[0]);
    await syncNewUnifiedTransactionsWithoutCategories(userIds[1]);
    const projectedRows = await prisma.unifiedTransactions.findMany({
      where: {
        userId: { in: userIds },
        sourceType: "credit_card",
        transactionId: sharedTransactionId,
      },
      select: { userId: true, accountId: true, amount: true },
      orderBy: { userId: "asc" },
    });

    expect(projectedRows).toEqual([
      {
        userId: userIds[0],
        accountId: sharedCreditCardAccountId,
        amount: 10,
      },
      {
        userId: userIds[1],
        accountId: sharedCreditCardAccountId,
        amount: 11,
      },
    ]);
  });
});
