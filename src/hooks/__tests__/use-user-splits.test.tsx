import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useUserSplits } from "@/hooks/use-user-splits";
import { getUserSplits } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  getUserSplits: jest.fn(),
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

describe("useUserSplits", () => {
  const mockGetUserSplits = getUserSplits as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns splits data once loaded", async () => {
    mockGetUserSplits.mockResolvedValue({
      splits: [
        {
          id: "split-1",
          groupId: "group-1",
          groupName: "Grupo",
          groupIcon: null,
          unifiedTransactionId: "txn-1",
          transactionName: "Compra",
          transactionDateTime: "2025-01-15T12:00:00.000Z",
          transactionDate: "2025-01-15T00:00:00.000Z",
          category: "Mercado",
          creditDebitType: "DEBITO",
          totalAmountCents: 1000,
          userShareAmountCents: 500,
          userShareBps: 5000,
          paidByCurrentUser: true,
          paidByUserId: "user-1",
          participants: [],
        },
      ],
      byTransactionId: {
        "txn-1": {
          id: "split-1",
          groupId: "group-1",
          groupName: "Grupo",
          groupIcon: null,
          unifiedTransactionId: "txn-1",
          transactionName: "Compra",
          transactionDateTime: "2025-01-15T12:00:00.000Z",
          transactionDate: "2025-01-15T00:00:00.000Z",
          category: "Mercado",
          creditDebitType: "DEBITO",
          totalAmountCents: 1000,
          userShareAmountCents: 500,
          userShareBps: 5000,
          paidByCurrentUser: true,
          paidByUserId: "user-1",
          participants: [],
        },
      },
    });

    const { result } = renderHook(() => useUserSplits(3), { wrapper });

    await waitFor(() => {
      expect(result.current.splits).toHaveLength(1);
    });

    expect(mockGetUserSplits).toHaveBeenCalledWith(3);
    expect(result.current.splitsByTransactionId).toHaveProperty("txn-1");
    expect(result.current.isLoading).toBe(false);
  });

  it("exposes error when request fails", async () => {
    const error = new Error("Network error");
    mockGetUserSplits.mockRejectedValue(error);

    const { result } = renderHook(() => useUserSplits(6), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
      expect(result.current.error).toBe(error);
    });
  });
});
