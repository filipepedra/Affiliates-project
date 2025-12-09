import { run } from "../sync-user-data";
import { SyncMode, SyncTrigger } from "@prisma/client";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findFirst: jest.fn() },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/enqueue-sync-job", () => ({
  enqueueSyncJob: jest.fn(),
}));
const { enqueueSyncJob } = jest.requireMock("@/open-finance/enqueue-sync-job");

describe("scripts/sync-user-data", () => {
  let exitFn: jest.Mock;
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    exitFn = jest.fn();
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("calls enqueueSyncJob with SCRIPT/FULL and logs reuse message", async () => {
    prisma.user.findFirst.mockResolvedValue({ id: "u1", name: "User 1" });
    enqueueSyncJob.mockResolvedValue({ jobId: "job-1", status: "RUNNING", enqueued: false });

    await run(["u1"], exitFn);

    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "u1",
      mode: SyncMode.FULL,
      trigger: SyncTrigger.SCRIPT,
    });
    expect(logSpy).toHaveBeenCalledWith(
      "ℹ️  Sync job job-1 already running for user u1"
    );
    expect(exitFn).not.toHaveBeenCalled();
  });

  it("exits with code 1 when user is not found", async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    await run(["missing"], exitFn);

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(enqueueSyncJob).not.toHaveBeenCalled();
  });
});
