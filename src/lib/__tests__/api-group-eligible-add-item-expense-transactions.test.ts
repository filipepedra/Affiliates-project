import {
  api,
  getGroupEligibleAddItemExpenseTransactions,
} from "@/lib/api";

describe("getGroupEligibleAddItemExpenseTransactions", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("keeps registered-settlement exclusion and allows internal transfers", async () => {
    const getSpy = jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        data: {
          transactions: [],
          totalTransactions: 0,
        },
      },
    } as never);

    await getGroupEligibleAddItemExpenseTransactions("group-1", 90);

    const calledUrl = getSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("excludeRegisteredSettlements=1");
    expect(calledUrl).not.toContain("excludeInternalGroupTransfers=1");
  });
});
