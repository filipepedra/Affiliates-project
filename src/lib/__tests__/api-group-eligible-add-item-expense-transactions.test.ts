import {
  api,
  getEligibleUnifiedTransactions,
  getGroupEligibleAddItemExpenseTransactions,
} from "@/lib/api";

describe("getGroupEligibleAddItemExpenseTransactions", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("keeps registered-settlement exclusion, includes installments, and does not exclude internal transfers by default", async () => {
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
    expect(calledUrl).toContain("includeInstallments=1");
    expect(calledUrl).not.toContain("excludeInternalGroupTransfers=1");
  });

  it("serializes includeInstallments=false as an explicit opt-out flag", async () => {
    const getSpy = jest.spyOn(api, "get").mockResolvedValue({
      data: {
        success: true,
        data: {
          transactions: [],
          totalTransactions: 0,
        },
      },
    } as never);

    await getEligibleUnifiedTransactions(90, "DEBITO", {
      includeInstallments: false,
    });

    const calledUrl = getSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("includeInstallments=0");
  });
});
