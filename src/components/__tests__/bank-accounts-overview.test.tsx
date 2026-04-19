import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";

const push = jest.fn();
const mockUseHomeFinancialSummary = jest.fn();

jest.mock("@/hooks/use-accounts", () => ({
  useAccounts: () => ({
    accounts: [
      {
        id: "account-1",
        balance: { available: 1500 },
        organization: { logo: null },
        bankName: { shortName: "Banco Teste", longName: "Banco Teste" },
      },
    ],
  }),
}));

jest.mock("@/hooks/use-home-financial-summary", () => ({
  useHomeFinancialSummary: () => mockUseHomeFinancialSummary(),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push,
  }),
}));

jest.mock("@/components/bank-logo", () => ({
  BankLogo: () => <div data-testid="bank-logo" />,
}));

describe("BankAccountsOverview", () => {
  beforeEach(() => {
    push.mockClear();
    mockUseHomeFinancialSummary.mockReturnValue({
      homeFinancialSummary: {
        totalBalance: 1500,
        income: { currentPeriodTotal: 2000 },
        expenses: { currentPeriodTotal: 750 },
        creditCards: {
          totalBill: 1200,
          totalLimit: 37176.43,
        },
        period: {
          start: "2026-04-05T03:00:00.000Z",
          end: "2026-05-05T02:59:59.999Z",
          label: "abril",
        },
      },
      isLoadingHomeFinancialSummary: false,
      errorHomeFinancialSummary: null,
    });
  });

  it("replaces card placeholders with canonical totals and keeps navigation", () => {
    render(<BankAccountsOverview />);

    expect(screen.queryByText("Em breve")).not.toBeInTheDocument();
    expect(screen.getByText("R$ 1.200,00")).toBeInTheDocument();
    expect(screen.getByText("R$ 37.176,43")).toBeInTheDocument();
    expect(screen.getByText("R$ 2.000,00")).toBeInTheDocument();
    expect(screen.getByText("R$ 750,00")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Saldo total"));

    expect(push).toHaveBeenCalledWith("/financas");
  });

  it("shows loading skeletons while the home summary query is pending", () => {
    mockUseHomeFinancialSummary.mockReturnValue({
      homeFinancialSummary: null,
      isLoadingHomeFinancialSummary: true,
      errorHomeFinancialSummary: null,
    });

    const { container } = render(<BankAccountsOverview />);

    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(
      0
    );
  });

  it("keeps summary totals in an unknown state when the summary query fails", () => {
    mockUseHomeFinancialSummary.mockReturnValue({
      homeFinancialSummary: null,
      isLoadingHomeFinancialSummary: false,
      errorHomeFinancialSummary: new Error("fetch failed"),
    });

    render(<BankAccountsOverview />);

    expect(screen.getAllByText("Em breve")).toHaveLength(4);
    expect(screen.getAllByText("R$ 1.500,00")).toHaveLength(2);
  });
});
