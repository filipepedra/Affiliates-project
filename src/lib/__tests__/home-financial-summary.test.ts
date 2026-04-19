import { getHomeFinancialSummary } from "@/lib/home-financial-summary";
import { fetchUnifiedTransactions } from "@/lib/unified-transactions";
import { getSerializedCreditCardsForUser } from "@/lib/credit-cards";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    userAccountAccess: {
      findMany: jest.fn(),
    },
  },
}));

jest.mock("@/lib/unified-transactions", () => ({
  fetchUnifiedTransactions: jest.fn(),
}));

jest.mock("@/lib/credit-cards", () => ({
  getSerializedCreditCardsForUser: jest.fn(),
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
      { account: { availableAmount: 1000 } },
      { account: { availableAmount: 500 } },
    ]);
    (getSerializedCreditCardsForUser as jest.Mock).mockResolvedValue([
      {
        selectedBill: { billTotalAmount: 1200 },
        normalizedLimit: { limitAmount: 37176.43 },
      },
    ]);
    (fetchUnifiedTransactions as jest.Mock)
      .mockResolvedValueOnce({
        view: "summary",
        data: {
          monthlyTotals: [
            {
              month: "2026-04-05T03:00:00.000Z",
              label: "abril",
              total: 2000,
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        view: "summary",
        data: {
          monthlyTotals: [
            {
              month: "2026-04-05T03:00:00.000Z",
              label: "abril",
              total: 750,
            },
          ],
        },
      });
  });

  it("returns the current period based on monthStartDay", async () => {
    const result = await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(result).toEqual({
      totalBalance: 1500,
      income: { currentPeriodTotal: 2000 },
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

  it("requests expenses with settlement exclusion while keeping income untouched", async () => {
    await getHomeFinancialSummary({
      userId: "user-1",
      monthStartDay: 5,
    });

    expect(fetchUnifiedTransactions).toHaveBeenNthCalledWith(1, {
      userId: "user-1",
      creditDebitType: "CREDITO",
      view: "summary",
    });
    expect(fetchUnifiedTransactions).toHaveBeenNthCalledWith(2, {
      userId: "user-1",
      creditDebitType: "DEBITO",
      view: "summary",
      excludeRegisteredSettlements: true,
    });
  });
});
