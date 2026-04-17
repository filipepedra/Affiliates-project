import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { BankAccountsOverview } from "@/components/bank-accounts-overview";

const push = jest.fn();
const mockUseCreditCards = jest.fn();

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

jest.mock("@/hooks/use-all-transactions", () => ({
  useAllTransactions: () => ({
    allTransactions: [
      {
        id: "tx-income",
        amount: 2000,
        creditDebitType: "CREDITO",
        dateTime: "2026-04-10T12:00:00.000Z",
      },
      {
        id: "tx-expense",
        amount: 750,
        creditDebitType: "DEBITO",
        dateTime: "2026-04-11T12:00:00.000Z",
      },
    ],
  }),
}));

jest.mock("@/hooks/use-credit-cards", () => ({
  useCreditCards: () => mockUseCreditCards(),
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
  beforeAll(() => {
    jest.useFakeTimers({ legacyFakeTimers: false });
    jest.setSystemTime(new Date("2026-04-17T12:00:00.000Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    push.mockClear();
    mockUseCreditCards.mockReturnValue({
      creditCards: [
        {
          id: "card-1",
          consentId: "consent-1",
          brandName: "Banco Teste",
          name: "Ultraviolet",
          productType: "CREDITO",
          productAdditionalInfo: null,
          creditCardNetwork: "VISA",
          networkAdditionalInfo: null,
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          bankName: { longName: "Banco Teste", shortName: "Banco Teste" },
          organization: { name: "Banco Teste", logo: null },
          paymentMethods: [],
          bills: [],
          limits: [],
          selectedBill: {
            dueDate: new Date("2026-04-20T00:00:00.000Z"),
            billTotalAmount: 1200,
            billTotalAmountCurrency: "BRL",
          },
          normalizedLimit: {
            creditLineLimitType: "CREDITO_A_VISTA",
            consolidationType: "CONSOLIDADO",
            limitAmount: 37176.43,
            limitAmountCurrency: "BRL",
          },
        },
      ],
      isLoadingCreditCards: false,
      errorCreditCards: null,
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

  it("keeps card totals in an unknown state when the credit-card query fails", () => {
    mockUseCreditCards.mockReturnValue({
      creditCards: [],
      isLoadingCreditCards: false,
      errorCreditCards: new Error("fetch failed"),
    });

    render(<BankAccountsOverview />);

    expect(screen.getAllByText("Em breve")).toHaveLength(2);
    expect(screen.queryByText("R$ 0,00")).not.toBeInTheDocument();
  });
});
