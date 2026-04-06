import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGroupEligibleAddItemExpenseTransactions } from "@/lib/api";
import { useGroupEligibleAddItemExpenseTransactions } from "./use-group-eligible-add-item-expense-transactions";

jest.mock("@/lib/api", () => ({
  getGroupEligibleAddItemExpenseTransactions: jest.fn(),
}));

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0 },
    },
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return { queryClient, wrapper };
};

describe("useGroupEligibleAddItemExpenseTransactions", () => {
  const mockGetGroupEligibleAddItemExpenseTransactions =
    getGroupEligibleAddItemExpenseTransactions as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetGroupEligibleAddItemExpenseTransactions.mockResolvedValue([]);
  });

  it("uses default option values in query key when options are omitted", async () => {
    const { queryClient, wrapper } = createWrapper();

    renderHook(
      () => useGroupEligibleAddItemExpenseTransactions("group-1", 90, true),
      { wrapper }
    );

    await waitFor(() => {
      expect(mockGetGroupEligibleAddItemExpenseTransactions).toHaveBeenCalled();
    });

    expect(mockGetGroupEligibleAddItemExpenseTransactions).toHaveBeenCalledWith(
      "group-1",
      90,
      undefined
    );
    expect(
      queryClient.getQueryCache().find({
        queryKey: [
          "group-eligible-add-item-expense-transactions",
          "group-1",
          90,
          true,
          false,
        ],
      })
    ).toBeDefined();
  });

  it("uses explicit options in query key and request params", async () => {
    const { queryClient, wrapper } = createWrapper();
    const options = {
      includeInstallments: false,
      excludeInternalGroupTransfers: true,
    };

    renderHook(
      () =>
        useGroupEligibleAddItemExpenseTransactions(
          "group-1",
          90,
          true,
          options
        ),
      { wrapper }
    );

    await waitFor(() => {
      expect(mockGetGroupEligibleAddItemExpenseTransactions).toHaveBeenCalled();
    });

    expect(mockGetGroupEligibleAddItemExpenseTransactions).toHaveBeenCalledWith(
      "group-1",
      90,
      options
    );
    expect(
      queryClient.getQueryCache().find({
        queryKey: [
          "group-eligible-add-item-expense-transactions",
          "group-1",
          90,
          false,
          true,
        ],
      })
    ).toBeDefined();
  });
});
