import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getAdminUnifiedTransactionsSummary } from "@/lib/api";
import { useAdminUnifiedTransactions } from "@/hooks/use-admin-unified-transactions";

jest.mock("@/lib/api", () => ({
  getAdminUnifiedTransactionsSummary: jest.fn(),
}));

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0 },
    },
  });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>
    {children}
  </QueryClientProvider>
);

describe("useAdminUnifiedTransactions", () => {
  const mockGetAdminUnifiedTransactionsSummary =
    getAdminUnifiedTransactionsSummary as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("preserves backend period labels for chart rendering", async () => {
    mockGetAdminUnifiedTransactionsSummary.mockResolvedValue({
      monthlyTotals: [
        { month: "2025-12-01T00:00:00.000Z", total: 1000, label: "Dez/2025" },
      ],
      categoriesByMonth: [
        {
          month: "2025-12-01T00:00:00.000Z",
          label: "Dez/2025",
          categories: [],
        },
      ],
      overallCategories: [],
      totalTransactions: 0,
    });

    const { result } = renderHook(
      () => useAdminUnifiedTransactions("expenses", "user-1"),
      {
        wrapper,
      }
    );

    await waitFor(() => {
      expect(result.current.data?.monthlyTotals).toHaveLength(1);
    });

    expect(mockGetAdminUnifiedTransactionsSummary).toHaveBeenCalledWith({
      userId: "user-1",
      type: "DEBITO",
      excludeRegisteredSettlements: true,
    });
    expect(result.current.data?.monthlyTotals[0]?.label).toBe("Dez/2025");
    expect(result.current.data?.categoriesByMonth[0]?.label).toBe("Dez/2025");
  });

  it("does not request settlement exclusion for income", async () => {
    mockGetAdminUnifiedTransactionsSummary.mockResolvedValue({
      monthlyTotals: [
        { month: "2025-12-01T00:00:00.000Z", total: 500, label: "Dez/2025" },
      ],
      categoriesByMonth: [
        {
          month: "2025-12-01T00:00:00.000Z",
          label: "Dez/2025",
          categories: [],
        },
      ],
      overallCategories: [],
      totalTransactions: 0,
    });

    renderHook(() => useAdminUnifiedTransactions("income", "user-1"), {
      wrapper,
    });

    await waitFor(() => {
      expect(mockGetAdminUnifiedTransactionsSummary).toHaveBeenCalledWith({
        userId: "user-1",
        type: "CREDITO",
        excludeRegisteredSettlements: false,
      });
    });
  });
});
