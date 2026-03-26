import { openFinanceTokenManager } from "./openFinanceTokenManager";
import { OpenFinanceTokenResponse, requestOpenFinanceToken } from "./helper";

jest.mock("./helper", () => ({
  requestOpenFinanceToken: jest.fn(),
}));

const mockedRequestToken = requestOpenFinanceToken as jest.MockedFunction<
  typeof requestOpenFinanceToken
>;

describe("OpenFinanceTokenManager", () => {
  const originalSetTimeout = global.setTimeout;
  const originalTokenManagerTtl = process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS;

  beforeAll(() => {
    (global as unknown as { setTimeout: jest.Mock }).setTimeout = jest
      .fn()
      .mockImplementation((cb, _ms, ...args) => {
        cb(...args);
        return 0 as unknown as NodeJS.Timeout;
      });
  });

  afterAll(() => {
    global.setTimeout = originalSetTimeout;
    if (originalTokenManagerTtl === undefined) {
      delete process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS;
    } else {
      process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS = originalTokenManagerTtl;
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    openFinanceTokenManager.cleanupAll();
  });

  const createMockResponse = (
    token: string,
    expiresIn: number = 3600
  ): OpenFinanceTokenResponse => ({
    access_token: token,
    expires_in: expiresIn,
    refresh_expires_in: 7200,
    token_type: "Bearer",
    upgraded: false,
    "not-before-policy": 0,
    links: { self: "test-link" },
    meta: { requestDateTime: "2024-01-01T00:00:00Z" },
  });

  it("retrieves a token and reuses it if not expired", async () => {
    const mockResponse = createMockResponse("token-1");
    mockedRequestToken.mockResolvedValueOnce(mockResponse);
    const manager = openFinanceTokenManager.getInstance("scope-1");
    const token1 = await manager.getToken();
    const token2 = await manager.getToken();
    expect(token1).toBe("token-1");
    expect(token2).toBe("token-1");
    expect(mockedRequestToken).toHaveBeenCalledTimes(1);
  });

  it("refreshes token when expired", async () => {
    const shortLived = createMockResponse("short", 1); // 1s
    const renewed = createMockResponse("renewed");
    mockedRequestToken
      .mockResolvedValueOnce(shortLived)
      .mockResolvedValueOnce(renewed);
    const manager = openFinanceTokenManager.getInstance("scope-2");
    const token1 = await manager.getToken();
    expect(token1).toBe("short");
    // Next getToken should trigger a refresh
    const token2 = await manager.getToken();
    expect(token2).toBe("renewed");
    expect(mockedRequestToken).toHaveBeenCalledTimes(2);
  });

  it("handles multiple parallel getToken calls with only one refresh", async () => {
    const mockResponse = createMockResponse("race");
    let resolvePromise: (v: OpenFinanceTokenResponse) => void;
    const delayed = new Promise<OpenFinanceTokenResponse>(resolve => {
      resolvePromise = resolve;
    });
    mockedRequestToken.mockImplementation(() => delayed);
    const manager = openFinanceTokenManager.getInstance("scope-3");
    const p1 = manager.getToken();
    const p2 = manager.getToken();
    const p3 = manager.getToken();
    resolvePromise!(mockResponse);
    const [t1, t2, t3] = await Promise.all([p1, p2, p3]);
    expect(t1).toBe("race");
    expect(t2).toBe("race");
    expect(t3).toBe("race");
    expect(mockedRequestToken).toHaveBeenCalledTimes(1);
  });

  it("retries on failure and throws after max retries", async () => {
    const error = new Error("fail");
    mockedRequestToken.mockRejectedValue(error);
    const manager = openFinanceTokenManager.getInstance("scope-4");
    const promise = manager.getToken();
    await expect(promise).rejects.toThrow(/Failed to refresh/);
    expect(mockedRequestToken).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it("resets retry count and lastError on success", async () => {
    const error = new Error("fail");
    const success = createMockResponse("ok");
    mockedRequestToken
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(success);
    const manager = openFinanceTokenManager.getInstance("scope-5");
    const token = await manager.getToken();
    expect(token).toBe("ok");
    const status = manager.getStatus();
    expect(status.retryCount).toBe(0);
    expect(status.lastError).toBeNull();
  });

  it("performs background refresh and recovers from failure", async () => {
    const shortLived = createMockResponse("short", 1);
    const error = new Error("background fail");
    const renewed = createMockResponse("renewed");
    mockedRequestToken
      .mockResolvedValueOnce(shortLived)
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(renewed);
    const manager = openFinanceTokenManager.getInstance("scope-6");
    await manager.getToken();
    // Next getToken should recover
    const token = await manager.getToken();
    expect(token).toBe("renewed");
    expect(mockedRequestToken).toHaveBeenCalledTimes(3);
  });

  it("cleans up resources and can be reused after cleanup", async () => {
    const resp = createMockResponse("cleanup");
    mockedRequestToken.mockResolvedValue(resp);
    const manager = openFinanceTokenManager.getInstance("scope-7");
    await manager.getToken();
    expect(() => manager.cleanup()).not.toThrow();
    // Should be able to get a new token after cleanup
    // Make sure to reset the mock for the new call
    mockedRequestToken.mockClear();
    mockedRequestToken.mockResolvedValue(resp);
    const token = await manager.getToken();
    expect(token).toBe("cleanup");
  });

  it("handles multiple consent scopes independently", async () => {
    const respA = createMockResponse("A");
    const respB = createMockResponse("B");
    mockedRequestToken
      .mockResolvedValueOnce(respA)
      .mockResolvedValueOnce(respB);
    const managerA = openFinanceTokenManager.getInstance("scope-A");
    const managerB = openFinanceTokenManager.getInstance("scope-B");
    const [tokenA, tokenB] = await Promise.all([
      managerA.getToken(),
      managerB.getToken(),
    ]);
    expect(tokenA).toBe("A");
    expect(tokenB).toBe("B");
    expect(mockedRequestToken).toHaveBeenCalledTimes(2);
  });

  it("getStatus returns correct info", async () => {
    const resp = createMockResponse("status");
    mockedRequestToken.mockResolvedValue(resp);
    const manager = openFinanceTokenManager.getInstance("scope-status");
    await manager.getToken();
    const status = manager.getStatus();
    expect(status.hasToken).toBe(true);
    expect(status.expiresAt).toBeGreaterThan(Date.now());
    expect(status.timeUntilExpiry).toBeGreaterThan(0);
    expect(status.retryCount).toBe(0);
    expect(status.lastError).toBeNull();
    expect(status.isRefreshing).toBe(false);
    expect(status.consentScope).toBe("scope-status");
  });

  it("evicts stale instances based on TTL when requesting a new instance", () => {
    process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS = "1000";
    let now = 1_000;
    const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => now);

    openFinanceTokenManager.getInstance("scope-stale");
    now = 2_500;
    openFinanceTokenManager.getInstance("scope-fresh");

    const statuses = openFinanceTokenManager.getAllStatus();
    const scopes = statuses.map(status => status.consentScope);

    expect(scopes).toContain("scope-fresh");
    expect(scopes).not.toContain("scope-stale");

    nowSpy.mockRestore();
  });

  it("does not evict instances at the exact TTL boundary", () => {
    process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS = "1000";
    let now = 1_000;
    const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => now);

    openFinanceTokenManager.getInstance("scope-boundary");
    now = 2_000; // exactly TTL distance
    openFinanceTokenManager.getInstance("scope-trigger");

    const scopes = openFinanceTokenManager
      .getAllStatus()
      .map(status => status.consentScope);

    expect(scopes).toContain("scope-boundary");
    expect(scopes).toContain("scope-trigger");

    nowSpy.mockRestore();
  });

  it("uses fallback TTL when env value is not a strict integer", () => {
    process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS = "1000.5";
    let now = 1_000;
    const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => now);

    openFinanceTokenManager.getInstance("scope-fallback");
    now = 2_500;
    openFinanceTokenManager.getInstance("scope-trigger");

    const scopes = openFinanceTokenManager
      .getAllStatus()
      .map(status => status.consentScope);

    expect(scopes).toContain("scope-fallback");
    expect(scopes).toContain("scope-trigger");

    nowSpy.mockRestore();
  });

  it("clamps oversized TTL values to 24 hours", () => {
    process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS = "999999999";
    let now = 0;
    const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => now);

    openFinanceTokenManager.getInstance("scope-clamped");
    now = 86_400_001; // 24h + 1ms
    openFinanceTokenManager.getInstance("scope-trigger");

    const scopes = openFinanceTokenManager
      .getAllStatus()
      .map(status => status.consentScope);

    expect(scopes).not.toContain("scope-clamped");
    expect(scopes).toContain("scope-trigger");

    nowSpy.mockRestore();
  });

  it("evicts only stale scopes when multiple instances exist", () => {
    process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS = "1000";
    let now = 0;
    const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => now);

    openFinanceTokenManager.getInstance("scope-oldest"); // lastUsedAt=0
    now = 500;
    openFinanceTokenManager.getInstance("scope-middle"); // lastUsedAt=500
    now = 900;
    openFinanceTokenManager.getInstance("scope-newest"); // lastUsedAt=900

    now = 1_600;
    openFinanceTokenManager.getInstance("scope-trigger");

    const scopes = openFinanceTokenManager
      .getAllStatus()
      .map(status => status.consentScope);

    expect(scopes).not.toContain("scope-oldest");
    expect(scopes).not.toContain("scope-middle");
    expect(scopes).toContain("scope-newest");
    expect(scopes).toContain("scope-trigger");

    nowSpy.mockRestore();
  });
});
