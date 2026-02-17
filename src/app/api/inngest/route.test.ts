const mockServe = jest.fn();

const mockCategorizeFanout = { id: "categorize-fanout" };
const mockCategorizeWorker = { id: "categorize-worker" };
const mockSyncUser = { id: "sync-user" };
const mockDailySync = { id: "daily-sync" };

jest.mock("inngest/next", () => ({
  serve: (...args: unknown[]) => mockServe(...args),
}));

jest.mock("@/inngest/client", () => ({
  inngest: { id: "client" },
}));

jest.mock("@/inngest/functions", () => ({
  categorizeUncategorizedTransactionsFanout: mockCategorizeFanout,
  categorizeUncategorizedTransactions: mockCategorizeWorker,
  dailyOpenFinanceSync: mockDailySync,
  syncUser: mockSyncUser,
}));

describe("Inngest route registration gate", () => {
  const originalEnv = process.env;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    mockServe.mockReturnValue({
      GET: jest.fn(),
      POST: jest.fn(),
      PUT: jest.fn(),
    });
  });

  afterEach(() => {
    warnSpy.mockRestore();
    process.env = originalEnv;
  });

  it("registers daily scheduler when VERCEL_ENV is production", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.NODE_ENV = "production";

    await import("./route");

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockDailySync);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("skips daily scheduler and warns when VERCEL_ENV is not production", async () => {
    process.env.VERCEL_ENV = "preview";
    process.env.NODE_ENV = "production";

    await import("./route");

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).not.toContain(mockDailySync);
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-open-finance-sync schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "preview",
        nodeEnv: "production",
      })
    );
  });
});
