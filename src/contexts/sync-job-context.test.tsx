import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { SyncJobProvider } from "./sync-job-context";

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: jest.fn(() => ({
    isFetched: true,
    user: {
      cpf: "12345678900",
      accessLevel: "USER",
    },
  })),
}));

let mockSyncJobValue: ReturnType<typeof import("@/hooks/use-sync-job").useSyncJob>;

jest.mock("@/hooks/use-sync-job", () => ({
  useSyncJob: jest.fn(() => mockSyncJobValue),
}));

function TestTree() {
  return (
    <SyncJobProvider>
      <div>content</div>
    </SyncJobProvider>
  );
}

describe("SyncJobProvider cache invalidation", () => {
  beforeEach(() => {
    mockSyncJobValue = {
      jobId: null,
      status: null,
      progressPct: 0,
      step: null,
      message: null,
      error: null,
      isRunning: false,
      isVisible: false,
      start: jest.fn(),
      bootstrap: jest.fn(),
    };
  });

  it("invalidates data queries when sync job reaches SUCCESS", async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-1",
      status: "SUCCESS",
      progressPct: 100,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("does not invalidate twice for the same successful job", async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-1",
      status: "SUCCESS",
      progressPct: 100,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );
    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
    });
  });
});
