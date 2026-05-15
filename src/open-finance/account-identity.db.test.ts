import { prisma } from "@/lib/prisma";

const shouldRunDbTests =
  process.env.RUN_DB_TESTS === "true" && Boolean(process.env.DATABASE_URL);
const describeDb = shouldRunDbTests ? describe : describe.skip;

jest.setTimeout(120_000);

describeDb("bank account identity DB constraints", () => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const userId = `user-account-identity-${stamp}`;
  const sharedExternalAccountId = `shared-bank-account-${stamp}`;
  const accountTransactionId = `shared-account-tx-${stamp}`;
  const nonAccountTransactionId = `shared-card-tx-${stamp}`;
  const nonAccountId = `card-account-${stamp}`;
  const accountIds: string[] = [];

  afterAll(async () => {
    await prisma.unifiedTransactions.deleteMany({
      where: {
        OR: [
          { transactionId: accountTransactionId },
          { transactionId: nonAccountTransactionId },
        ],
      },
    });
    await prisma.account.deleteMany({
      where: { id: { in: accountIds } },
    });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  function unifiedRow(overrides: {
    sourceType: string;
    transactionId: string;
    accountId: string | null;
    accountDbId?: string | null;
    amount?: number;
  }) {
    const amount = overrides.amount ?? 10;
    return {
      sourceType: overrides.sourceType,
      transactionId: overrides.transactionId,
      transactionName: `Transaction ${stamp}`,
      brazilianAmount: amount,
      amount,
      currency: "BRL",
      transactionDate: new Date("2026-05-14T00:00:00.000Z"),
      transactionDateTime: new Date("2026-05-14T12:00:00.000Z"),
      creditDebitType: "DEBITO",
      transactionType: null,
      paymentType: null,
      payeeMcc: null,
      chargeNumber: null,
      chargeIdentificator: null,
      otherCreditsType: null,
      feeType: null,
      isInstallment: false,
      userId,
      accountId: overrides.accountId,
      accountDbId: overrides.accountDbId ?? null,
      monthYear: "2026-05",
      dayOfWeek: 4,
      amountAbs: Math.abs(amount),
      bankName: null,
      sameHolder: false,
      partiePersonType: null,
      partieCnpjCpf: null,
      isBillPayment: false,
      isInvestment: false,
      category: null,
    };
  }

  it("dedupes account rows by accountDbId and non-account rows by partial unique index", async () => {
    await prisma.user.create({
      data: {
        id: userId,
        clerkId: `clerk-${stamp}`,
        email: `account-identity-${stamp}@example.com`,
        cpf: `9${stamp.replace(/\D/g, "")}`.padEnd(11, "0").slice(0, 11),
      },
    });

    const [brandAAccount, brandBAccount] = await Promise.all(
      ["brand-a", "brand-b"].map(brandId =>
        prisma.account.create({
          data: {
            accountId: sharedExternalAccountId,
            brandId: `${brandId}-${stamp}`,
            brandName: brandId,
            type: "CONTA_DEPOSITO_A_VISTA",
            compeCode: "001",
            number: `000${brandId}`,
            checkDigit: "0",
            branchCode: "0001",
            subtype: "CONTA_DEPOSITO_A_VISTA",
            currency: "BRL",
          },
        })
      )
    );
    accountIds.push(brandAAccount.id, brandBAccount.id);

    await prisma.unifiedTransactions.createMany({
      data: [
        unifiedRow({
          sourceType: "account",
          transactionId: accountTransactionId,
          accountId: sharedExternalAccountId,
          accountDbId: brandAAccount.id,
          amount: 10,
        }),
        unifiedRow({
          sourceType: "account",
          transactionId: accountTransactionId,
          accountId: sharedExternalAccountId,
          accountDbId: brandBAccount.id,
          amount: 11,
        }),
        unifiedRow({
          sourceType: "account",
          transactionId: accountTransactionId,
          accountId: sharedExternalAccountId,
          accountDbId: brandAAccount.id,
          amount: 99,
        }),
      ],
      skipDuplicates: true,
    });

    await prisma.unifiedTransactions.createMany({
      data: [
        unifiedRow({
          sourceType: "credit_card",
          transactionId: nonAccountTransactionId,
          accountId: nonAccountId,
          amount: 20,
        }),
        unifiedRow({
          sourceType: "credit_card",
          transactionId: nonAccountTransactionId,
          accountId: nonAccountId,
          amount: 99,
        }),
      ],
      skipDuplicates: true,
    });

    const accountRows = await prisma.unifiedTransactions.findMany({
      where: {
        sourceType: "account",
        transactionId: accountTransactionId,
      },
      select: { accountDbId: true, amount: true },
      orderBy: { amount: "asc" },
    });
    const nonAccountRows = await prisma.unifiedTransactions.findMany({
      where: {
        sourceType: "credit_card",
        transactionId: nonAccountTransactionId,
      },
      select: { accountId: true, accountDbId: true, amount: true },
    });

    expect(accountRows).toEqual([
      { accountDbId: brandAAccount.id, amount: 10 },
      { accountDbId: brandBAccount.id, amount: 11 },
    ]);
    expect(nonAccountRows).toEqual([
      { accountId: nonAccountId, accountDbId: null, amount: 20 },
    ]);
  });
});
