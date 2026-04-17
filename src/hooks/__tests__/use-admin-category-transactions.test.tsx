import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getAdminCategoryTransactions } from "@/lib/api";
import { useAdminUnifiedTransactions } from "@/hooks/use-admin-unified-transactions";
import { useAdminCategoryTransactions } from "@/hooks/use-admin-category-transactions";

jest.mock("@/lib/api", () => ({
  getAdminCategoryTransactions: jest.fn(),
}));

jest.mock("@/hooks/use-admin-unified-transactions", () => ({
  useAdminUnifiedTransactions: jest.fn(),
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

describe("useAdminCategoryTransactions", () => {
  const mockGetAdminCategoryTransactions =
    getAdminCategoryTransactions as jest.Mock;
  const mockUseAdminUnifiedTransactions =
    useAdminUnifiedTransactions as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();

    mockUseAdminUnifiedTransactions.mockReturnValue({
      data: {
        monthlyTotals: [
          { month: "2025-12-01T00:00:00.000Z", total: 100, label: "Dez/2025" },
        ],
        categoriesByMonth: [
          {
            month: "2025-12-01T00:00:00.000Z",
            label: "Dez/2025",
            categories: [{ name: "Food", value: 100 }],
          },
        ],
        overallCategories: [{ name: "Food", value: 100 }],
        totalTransactions: 1,
      },
      isLoading: false,
      error: null,
    });
  });

  it("mirrors user debit filtering by excluding registered settlements", async () => {
    mockGetAdminCategoryTransactions.mockResolvedValue({
      transactions: [
        {
          id: "txn-1",
          transactionName: "Compra",
          amount: 100,
          dateTime: "2025-12-10T10:00:00.000Z",
          transactionDateTime: "2025-12-10T10:00:00.000Z",
          creditDebitType: "DEBITO",
        },
      ],
      totalTransactions: 1,
    });

    renderHook(
      () => useAdminCategoryTransactions("expenses", 0, "Food", "user-1", 1),
      { wrapper }
    );

    await waitFor(() => {
      expect(mockGetAdminCategoryTransactions).toHaveBeenCalledWith({
        userId: "user-1",
        type: "DEBITO",
        category: "Food",
        excludeRegisteredSettlements: true,
      });
    });
  });

  it("keeps income category requests unfiltered", async () => {
    mockGetAdminCategoryTransactions.mockResolvedValue({
      transactions: [
        {
          id: "txn-2",
          transactionName: "Salario",
          amount: 5000,
          dateTime: "2025-12-10T10:00:00.000Z",
          transactionDateTime: "2025-12-10T10:00:00.000Z",
          creditDebitType: "CREDITO",
        },
      ],
      totalTransactions: 1,
    });

    renderHook(
      () => useAdminCategoryTransactions("income", 0, "Salario", "user-1", 1),
      { wrapper }
    );

    await waitFor(() => {
      expect(mockGetAdminCategoryTransactions).toHaveBeenCalledWith({
        userId: "user-1",
        type: "CREDITO",
        category: "Salario",
        excludeRegisteredSettlements: false,
      });
    });
  });
});
