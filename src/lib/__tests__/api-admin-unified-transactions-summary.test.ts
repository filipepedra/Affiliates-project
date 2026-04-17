import {
  api,
  getAdminCategoryTransactions,
  getAdminUnifiedTransactionsList,
  getAdminUnifiedTransactionsSummary,
} from "@/lib/api";

function expectCalledUrlToContainQuery(
  calledUrl: string,
  expectedParams: Record<string, string>
) {
  const parsedUrl = new URL(calledUrl, "http://localhost");

  Object.entries(expectedParams).forEach(([key, value]) => {
    expect(parsedUrl.searchParams.get(key)).toBe(value);
  });
}

describe("getAdminUnifiedTransactionsSummary", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("keeps backend labels when they are present", async () => {
    jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        view: "summary",
        data: {
          monthlyTotals: [
            {
              month: "2025-12-01T00:00:00.000Z",
              total: 1000,
              label: "Dez/2025",
            },
          ],
          categoriesByMonth: [
            {
              month: "2025-12-01T00:00:00.000Z",
              label: "Dez/2025",
              categories: [],
            },
          ],
          overallCategories: [],
          totalTransactions: 0,
        },
      },
    } as never);

    const result = await getAdminUnifiedTransactionsSummary({
      userId: "user-1",
      type: "DEBITO",
    });

    expect(result.monthlyTotals[0]?.label).toBe("Dez/2025");
    expect(result.categoriesByMonth[0]?.label).toBe("Dez/2025");
  });

  it("falls back to month when label is missing", async () => {
    jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        view: "summary",
        data: {
          monthlyTotals: [
            {
              month: "2025-12-01T00:00:00.000Z",
              total: 1000,
            },
          ],
          categoriesByMonth: [
            {
              month: "2025-12-01T00:00:00.000Z",
              categories: [],
            },
          ],
          overallCategories: [],
          totalTransactions: 0,
        },
      },
    } as never);

    const result = await getAdminUnifiedTransactionsSummary({
      userId: "user-1",
      type: "DEBITO",
    });

    expect(result.monthlyTotals[0]?.label).toBe("2025-12-01T00:00:00.000Z");
    expect(result.categoriesByMonth[0]?.label).toBe("2025-12-01T00:00:00.000Z");
  });

  it("serializes false settlement exclusion explicitly for summary requests", async () => {
    const getSpy = jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        view: "summary",
        data: {
          monthlyTotals: [],
          categoriesByMonth: [],
          overallCategories: [],
          totalTransactions: 0,
        },
      },
    } as never);

    await getAdminUnifiedTransactionsSummary({
      userId: "user-1",
      type: "CREDITO",
      excludeRegisteredSettlements: false,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expectCalledUrlToContainQuery(getSpy.mock.calls[0][0], {
      userId: "user-1",
      type: "CREDITO",
      excludeRegisteredSettlements: "0",
    });
  });

  it("serializes false settlement exclusion explicitly for category requests", async () => {
    const getSpy = jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        view: "category",
        data: {
          transactions: [],
          totalTransactions: 0,
        },
      },
    } as never);

    await getAdminCategoryTransactions({
      userId: "user-1",
      type: "CREDITO",
      category: "Salario",
      excludeRegisteredSettlements: false,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expectCalledUrlToContainQuery(getSpy.mock.calls[0][0], {
      userId: "user-1",
      type: "CREDITO",
      category: "Salario",
      excludeRegisteredSettlements: "0",
    });
  });

  it("serializes false settlement exclusion explicitly for transaction list requests", async () => {
    const getSpy = jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        view: "transactions",
        data: {
          transactions: [],
          totalTransactions: 0,
        },
      },
    } as never);

    await getAdminUnifiedTransactionsList({
      userId: "user-1",
      type: "CREDITO",
      limit: 50,
      excludeRegisteredSettlements: false,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expectCalledUrlToContainQuery(getSpy.mock.calls[0][0], {
      userId: "user-1",
      type: "CREDITO",
      limit: "50",
      view: "transactions",
      excludeRegisteredSettlements: "0",
    });
  });

  it("serializes statement filters for admin transaction list requests", async () => {
    const getSpy = jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        view: "transactions",
        data: {
          transactions: [],
          totalTransactions: 0,
        },
      },
    } as never);

    await getAdminUnifiedTransactionsList({
      userId: "user-1",
      creditCardAccountId: "card-123",
      statementMode: true,
      limit: 25,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expectCalledUrlToContainQuery(getSpy.mock.calls[0][0], {
      userId: "user-1",
      creditCardAccountId: "card-123",
      statementMode: "1",
      limit: "25",
      view: "transactions",
    });
  });
});
