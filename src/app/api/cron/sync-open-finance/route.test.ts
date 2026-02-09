import * as Sentry from "@sentry/nextjs";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
} from "@/lib/cron-sync";
import { GET } from "./route";

jest.mock("@sentry/nextjs", () => ({
  captureMessage: jest.fn(),
}));

jest.mock("@/lib/cron-sync", () => ({
  enqueueDailyOpenFinanceSync: jest.fn(),
  markStaleSyncJobs: jest.fn(),
  syncUnifiedTransactionsForUsers: jest.fn(),
}));

jest.mock("@/lib/telemetry/sync-errors", () => ({
  SyncTelemetry: {
    captureStepError: jest.fn(),
  },
}));

const mockedEnqueueDailyOpenFinanceSync =
  enqueueDailyOpenFinanceSync as jest.MockedFunction<
    typeof enqueueDailyOpenFinanceSync
  >;
const mockedMarkStaleSyncJobs = markStaleSyncJobs as jest.MockedFunction<
  typeof markStaleSyncJobs
>;
const mockedSyncUnifiedTransactionsForUsers =
  syncUnifiedTransactionsForUsers as jest.MockedFunction<
    typeof syncUnifiedTransactionsForUsers
  >;

const mockedCaptureMessage = Sentry.captureMessage as jest.MockedFunction<
  typeof Sentry.captureMessage
>;

describe("GET /api/cron/sync-open-finance", () => {
  const originalCronSecret = process.env.CRON_SECRET;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    process.env.CRON_SECRET = "test-secret";
    mockedMarkStaleSyncJobs.mockResolvedValue({
      updated: 0,
      staleSince: new Date("2026-01-01T00:00:00.000Z"),
      stalePendingSince: new Date("2026-01-01T00:00:00.000Z"),
    });
  });

  afterEach(() => {
    logSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  afterAll(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
      return;
    }

    process.env.CRON_SECRET = originalCronSecret;
  });

  it("returns 401 for unauthorized requests and captures heartbeat", async () => {
    const request = new Request("http://localhost/api/cron/sync-open-finance", {
      method: "GET",
      headers: {
        authorization: "Bearer wrong-secret",
        "user-agent": "vercel",
        "x-vercel-id": "req_unauthorized",
      },
    });

    const response = await GET(request);

    expect(response.status).toBe(401);
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "cron.sync-open-finance.unauthorized",
      expect.objectContaining({
        level: "info",
        tags: expect.objectContaining({
          heartbeat_status: "unauthorized",
          trigger_source: "other",
        }),
        extra: expect.objectContaining({
          httpStatus: 401,
          vercelRequestId: "req_unauthorized",
        }),
      })
    );
    expect(mockedEnqueueDailyOpenFinanceSync).not.toHaveBeenCalled();
  });

  it("returns 401 when authorization header is missing", async () => {
    const request = new Request("http://localhost/api/cron/sync-open-finance", {
      method: "GET",
      headers: {
        "user-agent": "vercel-cron/1.0",
        "x-vercel-id": "req_missing_auth",
      },
    });

    const response = await GET(request);

    expect(response.status).toBe(401);
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "cron.sync-open-finance.unauthorized",
      expect.objectContaining({
        tags: expect.objectContaining({
          heartbeat_status: "unauthorized",
        }),
        extra: expect.objectContaining({
          httpStatus: 401,
          vercelRequestId: "req_missing_auth",
        }),
      })
    );
  });

  it("returns 500 when CRON_SECRET is missing and captures misconfigured heartbeat", async () => {
    delete process.env.CRON_SECRET;

    const request = new Request("http://localhost/api/cron/sync-open-finance", {
      method: "GET",
      headers: {
        "user-agent": "vercel-cron/1.0",
        "x-vercel-id": "req_misconfigured",
      },
    });

    const response = await GET(request);

    expect(response.status).toBe(500);
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "cron.sync-open-finance.misconfigured",
      expect.objectContaining({
        level: "fatal",
        tags: expect.objectContaining({
          heartbeat_status: "misconfigured",
          trigger_source: "vercel-cron",
        }),
        extra: expect.objectContaining({
          httpStatus: 500,
          vercelRequestId: "req_misconfigured",
        }),
      })
    );
  });

  it("returns 200 on successful flow and captures started/completed heartbeats", async () => {
    mockedEnqueueDailyOpenFinanceSync.mockResolvedValue({
      status: "completed",
      duration: "100ms",
      message: "Jobs enqueued",
      results: [
        { userId: "u1", userName: "User 1", success: true },
        {
          userId: "u2",
          userName: "User 2",
          success: false,
          error: "enqueue failed",
        },
      ],
      usersWithNewTransactions: ["u1"],
    });
    mockedSyncUnifiedTransactionsForUsers.mockResolvedValue({
      usersProcessed: 1,
      totalTransactions: 2,
      newTransactionsInserted: 2,
      categorizedCount: 0,
      categorizationQueued: 1,
      usersFailed: 0,
      errors: [],
    });

    const request = new Request("http://localhost/api/cron/sync-open-finance", {
      method: "GET",
      headers: {
        authorization: "Bearer test-secret",
        "user-agent": "vercel-cron/1.0",
        "x-vercel-id": "req_success",
      },
    });

    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe("completed");
    expect(data.unifiedTransactions.usersProcessed).toBe(1);
    expect(mockedCaptureMessage).toHaveBeenNthCalledWith(
      1,
      "cron.sync-open-finance.started",
      expect.objectContaining({
        tags: expect.objectContaining({
          heartbeat_status: "started",
          trigger_source: "vercel-cron",
        }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenNthCalledWith(
      2,
      "cron.sync-open-finance.completed",
      expect.objectContaining({
        level: "info",
        tags: expect.objectContaining({
          heartbeat_status: "completed",
          trigger_source: "vercel-cron",
        }),
        extra: expect.objectContaining({
          httpStatus: 200,
          usersAttempted: 2,
          usersSucceeded: 1,
          usersFailed: 1,
          unifiedUsersProcessed: 1,
          vercelRequestId: "req_success",
        }),
      })
    );
  });

  it("returns 500 when enqueue summary fails and captures failed heartbeat", async () => {
    mockedEnqueueDailyOpenFinanceSync.mockResolvedValue({
      status: "error",
      duration: "100ms",
      message: "db down",
      results: [
        { userId: "u1", userName: "User 1", success: true },
        {
          userId: "u2",
          userName: "User 2",
          success: false,
          error: "enqueue failed",
        },
      ],
      usersWithNewTransactions: [],
    });

    const request = new Request("http://localhost/api/cron/sync-open-finance", {
      method: "GET",
      headers: {
        authorization: "Bearer test-secret",
        "user-agent": "MyBot vercel_cron",
        "x-vercel-id": "req_failed",
      },
    });

    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.status).toBe("error");
    expect(data.unifiedTransactions).toEqual({
      usersProcessed: 0,
      totalTransactions: 0,
      newTransactionsInserted: 0,
      categorizedCount: 0,
      categorizationQueued: 0,
      usersFailed: 0,
      errors: [],
    });
    expect(mockedCaptureMessage).toHaveBeenNthCalledWith(
      1,
      "cron.sync-open-finance.started",
      expect.objectContaining({
        tags: expect.objectContaining({ heartbeat_status: "started" }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenNthCalledWith(
      2,
      "cron.sync-open-finance.failed",
      expect.objectContaining({
        level: "error",
        tags: expect.objectContaining({
          heartbeat_status: "failed",
          trigger_source: "vercel-cron",
        }),
        extra: expect.objectContaining({
          httpStatus: 500,
          usersAttempted: 2,
          usersSucceeded: 1,
          usersFailed: 1,
          vercelRequestId: "req_failed",
        }),
      })
    );
  });
});
