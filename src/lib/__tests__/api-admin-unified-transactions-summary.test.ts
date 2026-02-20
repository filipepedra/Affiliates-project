import {
  api,
  getAdminUnifiedTransactionsSummary,
} from "@/lib/api";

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
    expect(result.categoriesByMonth[0]?.label).toBe(
      "2025-12-01T00:00:00.000Z"
    );
  });
});
