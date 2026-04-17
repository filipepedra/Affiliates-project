import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getAdminUnifiedTransactionsList } from "@/lib/api";
import { useAdminAllTransactions } from "@/hooks/use-admin-all-transactions";

jest.mock("@/lib/api", () => ({
  getAdminUnifiedTransactionsList: jest.fn(),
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

describe("useAdminAllTransactions", () => {
  const mockGetAdminUnifiedTransactionsList =
    getAdminUnifiedTransactionsList as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("mirrors /financas debit filtering by excluding registered settlements", async () => {
    mockGetAdminUnifiedTransactionsList.mockResolvedValue({
      transactions: [],
      totalTransactions: 0,
    });

    renderHook(() => useAdminAllTransactions("user-1"), {
      wrapper,
    });

    await waitFor(() => {
      expect(mockGetAdminUnifiedTransactionsList).toHaveBeenCalledWith({
        userId: "user-1",
        limit: 500,
        excludeRegisteredSettlements: true,
      });
    });
  });
});
