import { getHomeFinancialSummary } from "@/lib/home-financial-summary";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    userAccountAccess: {
      findMany: jest.fn(),
    },
    unifiedTransactions: {
      findMany: jest.fn(),
    },
    creditCard: {
      findMany: jest.fn(),
    },
  },
}));

const { prisma } = jest.requireMock("@/lib/prisma");

describe("getHomeFinancialSummary", () => {
  beforeAll(() => {
    jest.useFakeTimers({ legacyFakeTimers: false });
    jest.setSystemTime(new Date("2026-04-17T12:00:00.000Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.userAccountAccess.findMany.mockResolvedValue([
      {
        account: {
          compeCode: "001",
          availableAmount: 1000,
          automaticallyInvestedAmount: 0,
        },
      },
      {
        account: {
          compeCode: "001",
          availableAmount: 500,
          automaticallyInvestedAmount: 0,
        },
      },
    ]);
    prisma.creditCard.findMany.mockResolvedValue([
      {
        paymentMethod: [{ identificationNumber: "card-1" }],
        bills: [
          {
            dueDate: new Date("2026-05-08T03:00:00.000Z"),
            billTotalAmount: 1200,
            billTotalAmountCurrency: "BRL",
          },
        ],
        limits: [
          {
            id: "limit-1",
            identificationNumber: "card-1",
            creditLineLimitType: "CREDITO_A_VISTA",
            consolidationType: "CONSOLIDADO",
            lineName: "Limite",
            lineNameAdditionalInfo: null,
            isLimitFlexible: false,
            limitAmount: 37176.43,
            limitAmountCurrency: "BRL",
            limitAmountReason: null,
            usedAmount: 0,
            usedAmountCurrency: "BRL",
            availableAmount: 37176.43,
            availableAmountCurrency: "BRL",
            customizedLimitAmount: null,
            customizedLimitAmountCurrency: null,
          },
        ],
      },
    ]);
    prisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        creditDebitType: "CREDITO",
        amount: -100,
        brazilianAmount: 2000,
        splitSettlement: null,
      },
      {
        creditDebitType: "DEBITO",
        amount: 750,
        brazilianAmount: null,
        splitSettlement: null,
      },
      {
        creditDebitType: "DEBITO",
        amount: 999,
        brazilianAmount: null,
        splitSettlement: { id: "settlement-1" },
      },
      {
        creditDebitType: "CREDITO",
        amount: 500,
        brazilianAmount: null,
        splitSettlement: { id: "settlement-2" },
      },
    ]);
  });

  it("returns the current period based on monthStartDay", async () => {
    const result = await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(result).toEqual({
      totalBalance: 1500,
      income: { currentPeriodTotal: 2500 },
      expenses: { currentPeriodTotal: 750 },
      creditCards: {
        totalBill: 1200,
        totalLimit: 37176.43,
      },
      period: {
        start: "2026-04-05T03:00:00.000Z",
        end: "2026-05-05T02:59:59.999Z",
        label: "abril",
      },
    });
  });

  it("uses only availableAmount for Itaú when amounts are equal (Personalité inclusive reporting)", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValue([
      {
        account: {
          compeCode: "341",
          availableAmount: 1.06,
          automaticallyInvestedAmount: 1.06,
        },
      },
    ]);

    const result = await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(result.totalBalance).toBeCloseTo(1.06, 2);
  });

  it("sums for Itaú when availableAmount is zero and automaticallyInvestedAmount is non-zero (all-in fund)", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValue([
      {
        account: {
          compeCode: "341",
          availableAmount: 0,
          automaticallyInvestedAmount: 500,
        },
      },
    ]);

    const result = await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(result.totalBalance).toBeCloseTo(500, 2);
  });

  it("sums availableAmount and automaticallyInvestedAmount for Itaú (Fundo Automático)", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValue([
      {
        account: {
          compeCode: "341",
          availableAmount: 1,
          automaticallyInvestedAmount: 3082.05,
        },
      },
      {
        account: {
          compeCode: "001",
          availableAmount: 500,
          automaticallyInvestedAmount: 0,
        },
      },
    ]);

    const result = await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(result.totalBalance).toBeCloseTo(3583.05, 2);
  });

  it("uses only availableAmount for non-Itaú banks even when automaticallyInvestedAmount > 0", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValue([
      {
        account: {
          compeCode: "260",
          availableAmount: 2.03,
          automaticallyInvestedAmount: 2.03,
        },
      },
    ]);

    const result = await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(result.totalBalance).toBeCloseTo(2.03, 2);
  });

  it("queries only the current custom period and preserves settlement rules", async () => {
    await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(prisma.unifiedTransactions.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        creditDebitType: {
          in: ["CREDITO", "DEBITO"],
        },
        isBillPayment: false,
        isInvestment: false,
        OR: [{ sameHolder: false }, { category: { not: null } }],
        transactionDate: {
          gte: new Date("2026-04-05T03:00:00.000Z"),
          lte: new Date("2026-05-05T02:59:59.999Z"),
        },
      },
      select: {
        creditDebitType: true,
        amount: true,
        brazilianAmount: true,
        splitSettlement: {
          select: {
            id: true,
          },
        },
      },
    });

    expect(prisma.userAccountAccess.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        consent: { status: "AUTHORISED" },
      },
      select: {
        account: {
          select: {
            compeCode: true,
            availableAmount: true,
            automaticallyInvestedAmount: true,
          },
        },
      },
    });

    expect(prisma.creditCard.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        consent: { status: "AUTHORISED" },
      },
      orderBy: { createdAt: "desc" },
      select: {
        paymentMethod: {
          select: {
            identificationNumber: true,
          },
        },
        bills: {
          orderBy: {
            dueDate: "desc",
          },
          take: 1,
          select: {
            id: true,
            billId: true,
            dueDate: true,
            billTotalAmount: true,
            billTotalAmountCurrency: true,
            billMinimumAmount: true,
            billMinimumAmountCurrency: true,
            isInstalment: true,
          },
        },
        limits: {
          select: {
            id: true,
            identificationNumber: true,
            creditLineLimitType: true,
            consolidationType: true,
            lineName: true,
            lineNameAdditionalInfo: true,
            isLimitFlexible: true,
            limitAmount: true,
            limitAmountCurrency: true,
            limitAmountReason: true,
            usedAmount: true,
            usedAmountCurrency: true,
            availableAmount: true,
            availableAmountCurrency: true,
            customizedLimitAmount: true,
            customizedLimitAmountCurrency: true,
          },
        },
      },
    });
  });
});
