import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";

const mockUseHomeFinancialSummary = jest.fn();
const mockPush = jest.fn();

jest.mock("@/hooks/use-accounts", () => ({
  useAccounts: () => ({
    accounts: [
      {
        id: "account-1",
        balance: { available: 1500, automaticallyInvested: 0, total: 1500 },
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
    push: mockPush,
  }),
}));

jest.mock("@/components/bank-logo", () => ({
  BankLogo: () => <div data-testid="bank-logo" />,
}));

describe("BankAccountsOverview", () => {
  beforeEach(() => {
    mockPush.mockReset();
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

  it("replaces card placeholders with canonical totals in the new shell", () => {
    render(<BankAccountsOverview />);

    expect(screen.queryByText("Em breve")).not.toBeInTheDocument();
    expect(screen.getByText("R$ 1.200,00")).toBeInTheDocument();
    expect(screen.getByText("R$ 37.176,43")).toBeInTheDocument();
    expect(screen.getByText("R$ 2.000,00")).toBeInTheDocument();
    expect(screen.getByText("R$ 750,00")).toBeInTheDocument();
    expect(screen.getByText("Enviar")).toBeInTheDocument();
    expect(screen.getByText("Receber")).toBeInTheDocument();
    expect(screen.getByText("Dividir")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /enviar/i }));
    fireEvent.click(screen.getByRole("button", { name: /receber/i }));
    fireEvent.click(screen.getByRole("button", { name: /dividir/i }));

    expect(mockPush).toHaveBeenNthCalledWith(1, "/send");
    expect(mockPush).toHaveBeenNthCalledWith(2, "/receive");
    expect(mockPush).toHaveBeenNthCalledWith(3, "/split-group");
  });

  it("keeps shortcuts enabled in the accessibility tree", () => {
    render(<BankAccountsOverview />);

    expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Receber" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Dividir" })).toBeEnabled();
  });

  it("routes home cards to /analysis, /credit-cards, and /accounts", () => {
    render(<BankAccountsOverview />);

    fireEvent.click(screen.getByRole("button", { name: /contas/i }));
    fireEvent.click(screen.getByRole("button", { name: /cartões/i }));
    fireEvent.click(screen.getByRole("button", { name: /análises/i }));

    expect(mockPush).toHaveBeenNthCalledWith(1, "/accounts");
    expect(mockPush).toHaveBeenNthCalledWith(2, "/credit-cards");
    expect(mockPush).toHaveBeenNthCalledWith(3, "/analysis");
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
