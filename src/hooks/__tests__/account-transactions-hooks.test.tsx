import "@testing-library/jest-dom";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAccountTransactions } from "@/hooks/use-account-transactions";
import { useAdminAccountTransactions } from "@/hooks/use-admin-account-transactions";
import {
  getAdminUnifiedTransactionsList,
  getUnifiedTransactionsList,
} from "@/lib/api";

jest.mock("@/lib/api", () => ({
  getUnifiedTransactionsList: jest.fn(),
  getAdminUnifiedTransactionsList: jest.fn(),
}));

const buildPage = (limit = 20) => ({
  transactions: [],
  totalTransactions: 0,
  pagination: {
    nextCursor: null,
    hasMore: false,
    limit,
  },
});

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }

  return Wrapper;
}

describe("account transaction hooks", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getUnifiedTransactionsList as jest.Mock).mockResolvedValue(buildPage());
    (getAdminUnifiedTransactionsList as jest.Mock).mockResolvedValue(
      buildPage()
    );
  });

  it("normalizes account ids so reordered duplicates reuse the same query", async () => {
    const wrapper = createWrapper();
    const { rerender } = renderHook(
      ({ accountIds }) => useAccountTransactions(accountIds),
      {
        initialProps: {
          accountIds: ["account-2", "account-1", "account-2"],
        },
        wrapper,
      }
    );

    await waitFor(() => {
      expect(getUnifiedTransactionsList).toHaveBeenCalledWith({
        sourceType: "account",
        accountIds: ["account-1", "account-2"],
        limit: 20,
        cursor: undefined,
      });
    });

    rerender({ accountIds: ["account-1", "account-2"] });

    await waitFor(() => {
      expect(getUnifiedTransactionsList).toHaveBeenCalledTimes(1);
    });
  });

  it("does not fetch account transactions when no account ids are selected", async () => {
    const wrapper = createWrapper();

    renderHook(() => useAccountTransactions([]), {
      wrapper,
    });

    await waitFor(() => {
      expect(getUnifiedTransactionsList).not.toHaveBeenCalled();
    });
  });

  it("does not fetch admin account transactions without a target user", async () => {
    const wrapper = createWrapper();

    renderHook(() => useAdminAccountTransactions(["account-1"], undefined), {
      wrapper,
    });

    await waitFor(() => {
      expect(getAdminUnifiedTransactionsList).not.toHaveBeenCalled();
    });
  });
});
