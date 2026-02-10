import {
  fireEvent,
  render,
  screen,
  waitFor,
  act,
} from "@testing-library/react";

const mockSyncAllAccounts = jest.fn();
const mockApiPost = jest.fn();
const mockToast = jest.fn();

jest.mock("@/lib/api", () => ({
  syncAllAccounts: (...args: unknown[]) => mockSyncAllAccounts(...args),
  api: {
    post: (...args: unknown[]) => mockApiPost(...args),
  },
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

import SyncAllPage from "./page";

const ACTIVE_ADMIN_RUN_STORAGE_KEY = "admin-sync-all-active-run";

describe("SyncAllPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    jest.useRealTimers();
  });

  it("saves run data in localStorage after starting a sync", async () => {
    mockSyncAllAccounts.mockResolvedValue({
      status: "completed",
      duration: "100ms",
      message: "ok",
      results: [],
      usersWithNewTransactions: [],
      runId: "run-1",
      jobIds: ["job-1", "job-2"],
      usersTotal: 2,
      triggeredBy: "clerk-admin",
      type: "manual",
      accounts: { total: 2, successful: 2, failed: 0 },
      creditCards: { total: 0, successful: 0, failed: 0 },
      transactions: {
        total: 0,
        creditCardsTransactions: 0,
        accountsTransactions: 0,
      },
      unifiedTransactions: {
        usersProcessed: 0,
        totalTransactions: 0,
        newTransactionsInserted: 0,
        categorizedCount: 0,
        categorizationQueued: 0,
        usersFailed: 0,
        errors: [],
      },
    });

    mockApiPost.mockResolvedValue({
      data: {
        runId: "run-1",
        isProcessing: true,
        sync: {
          totalJobs: 2,
          finishedJobs: 0,
          runningJobs: 2,
          failedJobs: 0,
          progressPct: 0,
        },
        categorization: {
          phase: "waiting",
          totalDiscovered: 0,
          remaining: 0,
          progressPct: 0,
        },
        updatedAt: new Date().toISOString(),
      },
    });

    render(<SyncAllPage />);

    fireEvent.click(screen.getByRole("button", { name: "Sincronizar" }));

    await waitFor(() => {
      expect(window.localStorage.getItem(ACTIVE_ADMIN_RUN_STORAGE_KEY)).toBe(
        JSON.stringify({
          runId: "run-1",
          jobIds: ["job-1", "job-2"],
        })
      );
    });
  });

  it("resumes polling when there is an active run in localStorage", async () => {
    window.localStorage.setItem(
      ACTIVE_ADMIN_RUN_STORAGE_KEY,
      JSON.stringify({ runId: "run-1", jobIds: ["job-1"] })
    );

    mockApiPost.mockResolvedValue({
      data: {
        runId: "run-1",
        isProcessing: true,
        sync: {
          totalJobs: 1,
          finishedJobs: 0,
          runningJobs: 1,
          failedJobs: 0,
          progressPct: 0,
        },
        categorization: {
          phase: "waiting",
          totalDiscovered: 0,
          remaining: 0,
          progressPct: 0,
        },
        updatedAt: new Date().toISOString(),
      },
    });

    render(<SyncAllPage />);

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith("/admin/sync-status", {
        runId: "run-1",
        jobIds: ["job-1"],
      });
    });
  });

  it("renders waiting and running categorization states with two progress sections", async () => {
    jest.useFakeTimers();

    window.localStorage.setItem(
      ACTIVE_ADMIN_RUN_STORAGE_KEY,
      JSON.stringify({ runId: "run-1", jobIds: ["job-1"] })
    );

    mockApiPost
      .mockResolvedValueOnce({
        data: {
          runId: "run-1",
          isProcessing: true,
          sync: {
            totalJobs: 1,
            finishedJobs: 0,
            runningJobs: 1,
            failedJobs: 0,
            progressPct: 30,
          },
          categorization: {
            phase: "waiting",
            totalDiscovered: 0,
            remaining: 0,
            progressPct: 0,
          },
          updatedAt: new Date().toISOString(),
        },
      })
      .mockResolvedValueOnce({
        data: {
          runId: "run-1",
          isProcessing: true,
          sync: {
            totalJobs: 1,
            finishedJobs: 0,
            runningJobs: 1,
            failedJobs: 0,
            progressPct: 40,
          },
          categorization: {
            phase: "running",
            totalDiscovered: 10,
            remaining: 4,
            progressPct: 60,
          },
          updatedAt: new Date().toISOString(),
        },
      });

    render(<SyncAllPage />);

    await waitFor(() => {
      expect(screen.getByText("Sync por usuários")).toBeInTheDocument();
      expect(
        screen.getByText("Aguardando início da categorização")
      ).toBeInTheDocument();
    });

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });

    await waitFor(() => {
      expect(screen.getByText("4 restante(s) de 10")).toBeInTheDocument();
    });
  });

  it("clears localStorage when run is completed", async () => {
    window.localStorage.setItem(
      ACTIVE_ADMIN_RUN_STORAGE_KEY,
      JSON.stringify({ runId: "run-1", jobIds: ["job-1"] })
    );

    mockApiPost.mockResolvedValue({
      data: {
        runId: "run-1",
        isProcessing: false,
        sync: {
          totalJobs: 1,
          finishedJobs: 1,
          runningJobs: 0,
          failedJobs: 0,
          progressPct: 100,
        },
        categorization: {
          phase: "done",
          totalDiscovered: 5,
          remaining: 0,
          progressPct: 100,
        },
        updatedAt: new Date().toISOString(),
      },
    });

    render(<SyncAllPage />);

    await waitFor(() => {
      expect(window.localStorage.getItem(ACTIVE_ADMIN_RUN_STORAGE_KEY)).toBe(
        null
      );
    });
  });

  it("prevents duplicate sync starts on rapid repeated click", async () => {
    let resolveSync: ((value: unknown) => void) | null = null;
    mockSyncAllAccounts.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveSync = resolve;
        })
    );

    render(<SyncAllPage />);

    const syncButton = screen.getByRole("button", { name: "Sincronizar" });
    fireEvent.click(syncButton);
    fireEvent.click(syncButton);

    expect(mockSyncAllAccounts).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSync?.({
        status: "error",
        message: "failed",
        results: [],
        usersWithNewTransactions: [],
        duration: "0ms",
        runId: null,
        jobIds: [],
        usersTotal: 0,
        triggeredBy: "clerk-admin",
        type: "manual",
      });
    });
  });
});
