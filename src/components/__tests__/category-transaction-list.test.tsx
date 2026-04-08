import "@testing-library/jest-dom";
import React from "react";
import { render, screen } from "@testing-library/react";
import { CategoryTransactionList } from "@/components/category-transaction-list";
import { SplitModeContext } from "@/components/finances/SplitModeContext";
import type { CategoryTransaction } from "@/hooks/use-category-transactions";

jest.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 80,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 80,
      })),
    measureElement: jest.fn(),
  }),
}));

function buildTransaction(
  overrides: Partial<CategoryTransaction> = {}
): CategoryTransaction {
  return {
    id: overrides.id ?? "txn-1",
    transactionName: overrides.transactionName ?? "Transação",
    amount: overrides.amount ?? 10,
    dateTime: overrides.dateTime ?? "2025-04-01T12:00:00.000Z",
    transactionDateTime:
      overrides.transactionDateTime ?? "2025-04-01T12:00:00.000Z",
    category: overrides.category ?? "Compras",
    creditDebitType: overrides.creditDebitType ?? "DEBITO",
    sourceType: overrides.sourceType ?? undefined,
    isManual: overrides.isManual ?? undefined,
    manualTransactionId: overrides.manualTransactionId ?? undefined,
  };
}

describe("CategoryTransactionList", () => {
  it("renders the Manual badge only for manual transactions", () => {
    render(
      <SplitModeContext.Provider value={{ splitsByTransactionId: {} }}>
        <CategoryTransactionList
          transactions={[
            buildTransaction({
              id: "manual-1",
              transactionName: "Almoço manual",
              isManual: true,
              sourceType: "manual",
              manualTransactionId: "manual-origin-1",
            }),
            buildTransaction({
              id: "regular-1",
              transactionName: "Compra cartão",
              isManual: false,
              sourceType: "credit_card",
            }),
          ]}
        />
      </SplitModeContext.Provider>
    );

    const badges = screen.getAllByText("Manual");
    expect(badges).toHaveLength(1);
    expect(screen.getByText("Almoço manual")).toBeInTheDocument();
    expect(screen.getByText("Compra cartão")).toBeInTheDocument();
  });
});
