import "@testing-library/jest-dom";
import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  type QueryClientConfig,
} from "@tanstack/react-query";
import { useCreateManualTransaction } from "@/hooks/use-create-manual-transaction";
import { createManualTransaction } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  createManualTransaction: jest.fn(),
}));

function createWrapper(config?: QueryClientConfig) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
      mutations: {
        retry: false,
      },
    },
    ...config,
  });

  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }

  return { queryClient, Wrapper };
}

describe("useCreateManualTransaction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates the manual transaction and invalidates the expected queries", async () => {
    (createManualTransaction as jest.Mock).mockResolvedValue({
      id: "manual-1",
    });

    const { queryClient, Wrapper } = createWrapper();
    const invalidateQueriesSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useCreateManualTransaction(), {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.createManualTransaction({
        type: "expense",
        amount: 10.5,
        dateTime: "2025-04-01T15:00:00.000Z",
        description: "Almoço manual",
        category: "Compras",
      });
    });

    expect((createManualTransaction as jest.Mock).mock.calls[0]?.[0]).toEqual({
      type: "expense",
      amount: 10.5,
      dateTime: "2025-04-01T15:00:00.000Z",
      description: "Almoço manual",
      category: "Compras",
    });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["unified-transactions"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["category-transactions"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["eligible-unified-transactions"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["account-transactions"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["group-eligible-add-item-expense-transactions"],
    });
  });

  it("surfaces mutation errors without swallowing them", async () => {
    const expectedError = new Error("Erro ao criar transação manual");
    (createManualTransaction as jest.Mock).mockRejectedValue(expectedError);

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useCreateManualTransaction(), {
      wrapper: Wrapper,
    });

    await expect(
      result.current.createManualTransaction({
        type: "income",
        amount: 20,
        dateTime: "2025-04-01T15:00:00.000Z",
        description: "Freela",
        category: "Salário e renda",
      })
    ).rejects.toThrow("Erro ao criar transação manual");

    await waitFor(() => {
      expect(result.current.error).toBe(expectedError);
    });
  });
});
