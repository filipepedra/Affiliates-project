const mockServe = jest.fn();

const mockCategorizeFanout = { id: "categorize-fanout" };
const mockCategorizeWorker = { id: "categorize-worker" };
const mockBuildUserFinancialSnapshot = { id: "build-user-financial-snapshot" };
const mockSyncUser = { id: "sync-user" };
const mockDailySync = { id: "daily-sync" };
const mockDailySnapshotRebuild = { id: "daily-snapshot-rebuild" };
const mockPosthogErrorTrackingTest = { id: "posthog-error-tracking-test" };
const mockWeeklyDigestScheduler = { id: "weekly-digest-scheduler" };

jest.mock("inngest/next", () => ({
  serve: (...args: unknown[]) => mockServe(...args),
}));

jest.mock("@/inngest/client", () => ({
  inngest: { id: "client" },
}));

jest.mock("@/inngest/functions", () => ({
  buildUserFinancialSnapshot: mockBuildUserFinancialSnapshot,
  categorizeUncategorizedTransactionsFanout: mockCategorizeFanout,
  categorizeUncategorizedTransactions: mockCategorizeWorker,
  dailySnapshotRebuild: mockDailySnapshotRebuild,
  dailyOpenFinanceSync: mockDailySync,
  posthogErrorTrackingTest: mockPosthogErrorTrackingTest,
  syncUser: mockSyncUser,
  weeklyDigestScheduler: mockWeeklyDigestScheduler,
}));

describe("Inngest route registration gate", () => {
  const originalEnv = process.env;
  let warnSpy: jest.SpyInstance;

  async function importRouteInIsolation() {
    let routeModule: unknown;
    await jest.isolateModulesAsync(async () => {
      routeModule = await import("./route");
    });
    return routeModule;
  }

  beforeEach(() => {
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
    process.env = {
      ...process.env,
      VERCEL_ENV: "production",
      NODE_ENV: "production",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).not.toContain(mockPosthogErrorTrackingTest);
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).toContain(mockDailySync);
    expect(functions).toContain(mockDailySnapshotRebuild);
    expect(functions).toContain(mockWeeklyDigestScheduler);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("exports maxDuration as 800 for Inngest route", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "production",
      NODE_ENV: "production",
    };

    const routeModule = (await importRouteInIsolation()) as {
      maxDuration: number;
    };

    expect(routeModule.maxDuration).toBe(800);
  });

  it("registers weekly scheduler when VERCEL_ENV is production", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "production",
      NODE_ENV: "production",
      INNGEST_DISABLE_WEEKLY_DIGEST: undefined,
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).toContain(mockWeeklyDigestScheduler);
  });

  it("skips daily scheduler and warns for local production builds", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: undefined,
      NODE_ENV: "production",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).not.toContain(mockPosthogErrorTrackingTest);
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).not.toContain(mockDailySync);
    expect(functions).not.toContain(mockDailySnapshotRebuild);
    expect(functions).toContain(mockWeeklyDigestScheduler);
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-open-finance-sync schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "undefined",
        nodeEnv: "production",
      })
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-snapshot-rebuild schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "undefined",
        nodeEnv: "production",
        forcedDailySnapshot: "undefined",
      })
    );
  });

  it("skips daily scheduler and warns when VERCEL_ENV is not production", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "preview",
      NODE_ENV: "production",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).not.toContain(mockPosthogErrorTrackingTest);
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).not.toContain(mockDailySync);
    expect(functions).not.toContain(mockDailySnapshotRebuild);
    expect(functions).toContain(mockWeeklyDigestScheduler);
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-open-finance-sync schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "preview",
        nodeEnv: "production",
      })
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-snapshot-rebuild schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "preview",
        nodeEnv: "production",
        forcedDailySnapshot: "undefined",
      })
    );
  });

  it("registers daily scheduler when explicitly forced", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "preview",
      INNGEST_ENABLE_DAILY_SYNC: "true",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).toContain(mockDailySync);
    expect(functions).not.toContain(mockDailySnapshotRebuild);
    expect(functions).toContain(mockWeeklyDigestScheduler);
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-snapshot-rebuild schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "preview",
        forcedDailySnapshot: "undefined",
      })
    );
  });

  it("registers daily snapshot rebuild when explicitly forced", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "preview",
      INNGEST_ENABLE_DAILY_SNAPSHOT: "true",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).not.toContain(mockDailySync);
    expect(functions).toContain(mockDailySnapshotRebuild);
    expect(functions).toContain(mockWeeklyDigestScheduler);
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] daily-open-finance-sync schedule not registered for this deployment",
      expect.objectContaining({
        vercelEnv: "preview",
        forcedDailySync: "undefined",
      })
    );
    expect(console.warn).not.toHaveBeenCalledWith(
      "[inngest] daily-snapshot-rebuild schedule not registered for this deployment",
      expect.anything()
    );
  });

  it("registers PostHog verification function only with explicit opt-in outside production", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "preview",
      POSTHOG_VERIFICATION_ENABLED: "true",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).toContain(mockPosthogErrorTrackingTest);
  });

  it("registers weekly scheduler by default in preview builds even when daily is gated", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "preview",
      NODE_ENV: "production",
      INNGEST_ENABLE_DAILY_SYNC: undefined,
      INNGEST_DISABLE_WEEKLY_DIGEST: undefined,
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).toContain(mockWeeklyDigestScheduler);
    expect(functions).not.toContain(mockDailySync);
    expect(functions).not.toContain(mockDailySnapshotRebuild);
  });

  it("registers weekly scheduler by default in local builds", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: undefined,
      NODE_ENV: "production",
      INNGEST_DISABLE_WEEKLY_DIGEST: undefined,
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).toContain(mockWeeklyDigestScheduler);
  });

  it("skips weekly scheduler and warns when disable var is true", async () => {
    process.env = {
      ...process.env,
      VERCEL_ENV: "production",
      NODE_ENV: "production",
      INNGEST_DISABLE_WEEKLY_DIGEST: "true",
    };

    await importRouteInIsolation();

    expect(mockServe).toHaveBeenCalledTimes(1);
    const functions = mockServe.mock.calls[0][0].functions as Array<{
      id: string;
    }>;
    expect(functions).toContain(mockBuildUserFinancialSnapshot);
    expect(functions).not.toContain(mockWeeklyDigestScheduler);
    expect(console.warn).toHaveBeenCalledWith(
      "[inngest] weekly-digest-scheduler not registered",
      expect.objectContaining({
        vercelEnv: "production",
        disableWeeklyDigest: "true",
        reason: "disabled via INNGEST_DISABLE_WEEKLY_DIGEST=true",
      })
    );
  });
});
