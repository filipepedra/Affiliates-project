import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { RecentTransactionsList } from "@/components/recent-transactions-list";

jest.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: () => ({
    getVirtualItems: () => [],
    getTotalSize: () => 0,
  }),
}));

describe("RecentTransactionsList", () => {
  it("shows a placeholder when no transactions are provided", () => {
    render(<RecentTransactionsList transactions={[]} />);
    expect(screen.getByText("Nenhuma transação encontrada")).toBeInTheDocument();
  });
});
