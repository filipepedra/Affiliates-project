import { act, renderHook, waitFor } from "@testing-library/react";
import axios from "axios";
import { useSyncJob } from "./use-sync-job";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("useSyncJob", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("attaches to an existing RUNNING job and polls", async () => {
    const finishedAt = new Date().toISOString();

    mockedAxios.get
      .mockResolvedValueOnce({
        data: {
          job: {
            jobId: "job-1",
            status: "RUNNING",
            step: "accounts-details",
            progressPct: 20,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            finishedAt: null,
            error: null,
            message: null,
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          status: "SUCCESS",
          step: "unified",
          progressPct: 100,
          finishedAt,
          error: null,
          message: null,
        },
      });

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("RUNNING");
    });

    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(mockedAxios.get).toHaveBeenCalledWith(
      "/api/open-finance/sync/latest"
    );

    act(() => {
      jest.advanceTimersByTime(2000);
    });

    await waitFor(() => {
      expect(mockedAxios.get).toHaveBeenLastCalledWith(
        "/api/open-finance/sync/job-1"
      );
      expect(result.current.completionMarker).toBe(finishedAt);
    });
  });

  it("accepts 'resources' as the running step from latest payload", async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        job: {
          jobId: "job-resources",
          status: "RUNNING",
          step: "resources",
          progressPct: 15,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          finishedAt: null,
          error: null,
          message: "Resources synced",
        },
      },
    });

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    expect(result.current.status).toBe("RUNNING");
    expect(result.current.step).toBe("resources");
    expect(result.current.progressPct).toBe(15);
    expect(result.current.message).toBe("Resources synced");
  });

  it("skips triggering when last SUCCESS is within 1 hour", async () => {
    const recentDate = new Date(Date.now() - 30 * 60 * 1000).toISOString();

    mockedAxios.get.mockResolvedValueOnce({
      data: {
        job: {
          jobId: "job-2",
          status: "SUCCESS",
          step: "unified",
          progressPct: 100,
          createdAt: recentDate,
          updatedAt: recentDate,
          finishedAt: recentDate,
          error: null,
          message: null,
        },
      },
    });

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(result.current.isVisible).toBe(false);
    expect(result.current.completionMarker).toBe(recentDate);
  });

  it("triggers a new job when last SUCCESS is older than 1 hour", async () => {
    const oldDate = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    mockedAxios.get.mockResolvedValueOnce({
      data: {
        job: {
          jobId: "job-3",
          status: "SUCCESS",
          step: "unified",
          progressPct: 100,
          createdAt: oldDate,
          updatedAt: oldDate,
          finishedAt: oldDate,
          error: null,
          message: null,
        },
      },
    });
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        jobId: "job-4",
        status: "PENDING",
      },
    });

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    expect(mockedAxios.post).toHaveBeenCalledWith("/api/open-finance/sync", {});
    await waitFor(() => {
      expect(result.current.jobId).toBe("job-4");
    });
    expect(result.current.completionMarker).toBeNull();
  });

  it("triggers a new job when last status is ERROR", async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        job: {
          jobId: "job-5",
          status: "ERROR",
          step: "unified",
          progressPct: 100,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          finishedAt: null,
          error: "fail",
          message: "oops",
        },
      },
    });
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        jobId: "job-6",
        status: "PENDING",
      },
    });

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    expect(mockedAxios.post).toHaveBeenCalledWith("/api/open-finance/sync", {});
    await waitFor(() => {
      expect(result.current.jobId).toBe("job-6");
    });
  });

  it("sets ERROR and stops polling when status request fails", async () => {
    mockedAxios.get
      .mockResolvedValueOnce({
        data: {
          job: {
            jobId: "job-7",
            status: "RUNNING",
            step: "accounts-details",
            progressPct: 20,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            finishedAt: null,
            error: null,
            message: null,
          },
        },
      })
      .mockRejectedValueOnce(new Error("timeout"));

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    act(() => {
      jest.advanceTimersByTime(2000);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("ERROR");
    });
    expect(result.current.error).toBe(
      "Não foi possível atualizar o status da sincronização."
    );

    act(() => {
      jest.advanceTimersByTime(4000);
    });

    expect(mockedAxios.get).toHaveBeenCalledTimes(2);
  });

  it("keeps polling during projected categorization and stops on final SUCCESS", async () => {
    const finishedAt = new Date().toISOString();

    mockedAxios.get
      .mockResolvedValueOnce({
        data: {
          job: {
            jobId: "job-8",
            status: "RUNNING",
            step: "categorization-enqueued",
            progressPct: 92,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            finishedAt: null,
            error: null,
            message: "Categorizando transações...",
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          status: "RUNNING",
          step: "categorization-enqueued",
          progressPct: 96,
          error: null,
          message: "Categorizando transações...",
        },
      })
      .mockResolvedValueOnce({
        data: {
          status: "SUCCESS",
          step: "categorization-enqueued",
          progressPct: 100,
          updatedAt: finishedAt,
          error: null,
          message: "Sync completed",
        },
      });

    const { result } = renderHook(() => useSyncJob());

    await act(async () => {
      await result.current.bootstrap(true);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("RUNNING");
      expect(result.current.progressPct).toBe(92);
    });

    act(() => {
      jest.advanceTimersByTime(2000);
    });

    await waitFor(() => {
      expect(result.current.progressPct).toBe(96);
    });

    act(() => {
      jest.advanceTimersByTime(2000);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("SUCCESS");
      expect(result.current.progressPct).toBe(100);
      expect(result.current.completionMarker).toBe(finishedAt);
    });
  });
});
