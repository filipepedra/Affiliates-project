import React from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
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

let mockSyncJobValue: ReturnType<
  typeof import("@/hooks/use-sync-job").useSyncJob
>;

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

function TestTreeWithConsentsQuery({
  queryFn,
}: {
  queryFn: () => Promise<unknown[]>;
}) {
  return (
    <SyncJobProvider>
      <ConsentsObserver queryFn={queryFn} />
    </SyncJobProvider>
  );
}

function ConsentsObserver({ queryFn }: { queryFn: () => Promise<unknown[]> }) {
  useQuery({
    queryKey: ["consents"],
    queryFn,
  });

  return null;
}

function TestTreeWithGroupEligibleTransactionsQuery({
  queryFn,
}: {
  queryFn: () => Promise<unknown[]>;
}) {
  return (
    <SyncJobProvider>
      <GroupEligibleTransactionsObserver queryFn={queryFn} />
    </SyncJobProvider>
  );
}

function GroupEligibleTransactionsObserver({
  queryFn,
}: {
  queryFn: () => Promise<unknown[]>;
}) {
  useQuery({
    queryKey: [
      "group-eligible-add-item-expense-transactions",
      "group-1",
      90,
      true,
      false,
    ],
    queryFn,
  });

  return null;
}

describe("SyncJobProvider cache invalidation", () => {
  beforeEach(() => {
    mockSyncJobValue = {
      jobId: null,
      status: null,
      completionMarker: null,
      progressPct: 0,
      step: null,
      message: null,
      categorizationPhase: null,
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
      completionMarker: "2026-04-04T10:00:00.000Z",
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
      completionMarker: "2026-04-04T10:00:00.000Z",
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

  it("invalidates again for a new successful execution with the same jobId", async () => {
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
      completionMarker: "2026-04-04T10:00:00.000Z",
      progressPct: 100,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-1",
      status: "RUNNING",
      completionMarker: null,
      progressPct: 80,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-1",
      status: "SUCCESS",
      completionMarker: "2026-04-04T10:05:00.000Z",
      progressPct: 100,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("does not invalidate for non-SUCCESS statuses", async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-error",
      status: "ERROR",
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-canceled",
      status: "CANCELED",
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-success",
      status: "SUCCESS",
      completionMarker: "2026-04-04T10:00:00.000Z",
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

  it("invalidates once when status transitions from RUNNING to SUCCESS", async () => {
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
      status: "RUNNING",
      progressPct: 20,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-1",
      status: "SUCCESS",
      completionMarker: "2026-04-04T10:00:00.000Z",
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

  it("invalidates only expected root query keys", async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-keys",
      status: "SUCCESS",
      completionMarker: "2026-04-04T10:00:00.000Z",
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTree />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
    });

    const options = invalidateSpy.mock.calls[0]?.[0] as
      | { predicate?: (query: { queryKey: unknown[] }) => boolean }
      | undefined;
    const predicate = options?.predicate;
    expect(predicate).toBeDefined();
    if (!predicate) {
      throw new Error("Expected invalidateQueries predicate to be defined");
    }

    const expectedRoots = [
      "consents",
      "accounts",
      "transactions",
      "credit-cards",
      "credit-card-transactions",
      "unified-transactions",
      "category-transactions",
      "eligible-unified-transactions",
      "group-eligible-add-item-expense-transactions",
    ];

    for (const root of expectedRoots) {
      expect(predicate({ queryKey: [root] })).toBe(true);
    }

    expect(predicate({ queryKey: ["unknown-key"] })).toBe(false);
    expect(predicate({ queryKey: [123] })).toBe(false);
  });

  it("refetches active consents query after sync job SUCCESS", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const fetchSpy = jest
      .fn<Promise<[]>, []>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TestTreeWithConsentsQuery queryFn={fetchSpy} />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-refetch",
      status: "SUCCESS",
      completionMarker: "2026-04-04T10:00:00.000Z",
      progressPct: 100,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTreeWithConsentsQuery queryFn={fetchSpy} />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("refetches active group eligible transactions query after sync job SUCCESS", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const fetchSpy = jest
      .fn<Promise<[]>, []>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TestTreeWithGroupEligibleTransactionsQuery queryFn={fetchSpy} />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    mockSyncJobValue = {
      ...mockSyncJobValue,
      jobId: "job-refetch-group",
      status: "SUCCESS",
      completionMarker: "2026-04-04T10:00:00.000Z",
      progressPct: 100,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <TestTreeWithGroupEligibleTransactionsQuery queryFn={fetchSpy} />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });
});
