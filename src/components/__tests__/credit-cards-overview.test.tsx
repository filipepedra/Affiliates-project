import "@testing-library/jest-dom";
import React from "react";
import { render, screen } from "@testing-library/react";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";
import type { SerializedTransaction } from "@/lib/serializers/transaction";

jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CardHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CardTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/hooks/use-credit-cards", () => ({
  useCreditCards: () => ({
    creditCards: [],
    isLoadingCreditCards: false,
  }),
}));

jest.mock("@/hooks/use-unified-transactions", () => ({
  useCreditCardStatementTransactions: () => ({
    transactions: [],
    hasMore: false,
    fetchNextPage: jest.fn().mockResolvedValue(undefined),
    isLoadingTransactions: false,
    isFetchedTransactions: true,
    isFetchingNextPage: false,
    errorTransactions: null,
  }),
}));

jest.mock("@/components/bank-logo", () => ({
  BankLogo: () => <div data-testid="bank-logo" />,
}));

jest.mock("@/components/credit-card-network-logo", () => ({
  CreditCardNetworkLogo: () => <div data-testid="network-logo" />,
}));

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

jest.mock("@/components/credit-card-statement-list", () => ({
  CreditCardStatementList: ({
    transactions,
    hasMore,
  }: {
    transactions: SerializedTransaction[];
    hasMore: boolean;
  }) => (
    <div>
      Statement list: {transactions.map(tx => tx.name).join(", ")} / hasMore:
      {String(hasMore)}
    </div>
  ),
}));

jest.mock("@/components/ui/carousel", () => ({
  Carousel: ({
    children,
    setApi,
  }: {
    children: React.ReactNode;
    setApi?: (api: {
      selectedScrollSnap: () => number;
      on: (event: string, cb: () => void) => void;
      off: (event: string, cb: () => void) => void;
    }) => void;
  }) => {
    React.useEffect(() => {
      setApi?.({
        selectedScrollSnap: () => 0,
        on: () => undefined,
        off: () => undefined,
      });
    }, [setApi]);
    return <div>{children}</div>;
  },
  CarouselContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CarouselItem: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CarouselPrevious: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      Previous
    </button>
  ),
  CarouselNext: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      Next
    </button>
  ),
}));

const buildStatementHookResult = (
  overrides: Partial<{
    transactions: SerializedTransaction[];
    hasMore: boolean;
    fetchNextPage: () => Promise<unknown>;
    isLoadingTransactions: boolean;
    isFetchedTransactions: boolean;
    isFetchingNextPage: boolean;
    errorTransactions: Error | null;
  }> = {}
) => ({
  transactions: [],
  hasMore: false,
  fetchNextPage: jest.fn().mockResolvedValue(undefined),
  isLoadingTransactions: false,
  isFetchedTransactions: true,
  isFetchingNextPage: false,
  errorTransactions: null,
  ...overrides,
});

const buildCreditCard = (
  overrides: Partial<SerializedCreditCard> = {}
): SerializedCreditCard => ({
  id: overrides.id ?? "card-1",
  consentId: overrides.consentId ?? "consent-1",
  brandName: overrides.brandName ?? "Banco Teste",
  name: overrides.name ?? "Ultraviolet",
  productType: overrides.productType ?? "CREDITO",
  productAdditionalInfo: overrides.productAdditionalInfo ?? null,
  creditCardNetwork: overrides.creditCardNetwork ?? "VISA",
  networkAdditionalInfo: overrides.networkAdditionalInfo ?? null,
  lastTransactionUpdate: overrides.lastTransactionUpdate ?? null,
  lastTransactionSync: overrides.lastTransactionSync ?? null,
  bankName: overrides.bankName ?? {
    longName: "Banco Teste",
    shortName: "Banco Teste",
  },
  organization: overrides.organization ?? {
    name: "Banco Teste",
    logo: null,
  },
  paymentMethods: overrides.paymentMethods ?? [],
  bills: overrides.bills ?? [],
  limits: overrides.limits ?? [],
  selectedBill: overrides.selectedBill ?? null,
  normalizedLimit: overrides.normalizedLimit ?? null,
});

const buildTransaction = (
  overrides: Partial<SerializedTransaction> = {}
): SerializedTransaction => ({
  id: overrides.id ?? "tx-1",
  accountId: overrides.accountId ?? "card-1",
  name: overrides.name ?? "Compra",
  type: overrides.type ?? "COMPRA",
  paymentType: overrides.paymentType ?? "A_VISTA",
  amount: overrides.amount ?? 100,
  currency: overrides.currency ?? "BRL",
  brazilianAmount: overrides.brazilianAmount ?? 100,
  originalAmount: overrides.originalAmount ?? 100,
  originalCurrency: overrides.originalCurrency ?? "BRL",
  sourceType: overrides.sourceType ?? "credit_card",
  isManual: overrides.isManual ?? false,
  manualTransactionId: overrides.manualTransactionId ?? undefined,
  creditDebitType: overrides.creditDebitType ?? "DEBITO",
  dateTime: overrides.dateTime ?? "2026-04-10T00:00:00.000Z",
  category: overrides.category ?? "Compras",
  installment: overrides.installment ?? null,
  counterparty: overrides.counterparty ?? undefined,
});

describe("CreditCardsOverview", () => {
  it("uses canonical selected bill and normalized limit values", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            name: "Ultraviolet",
            selectedBill: {
              dueDate: new Date("2026-04-20T12:00:00.000Z"),
              billTotalAmount: 1200,
              billTotalAmountCurrency: "BRL",
            },
            normalizedLimit: {
              creditLineLimitType: "CREDITO_A_VISTA",
              consolidationType: "CONSOLIDADO",
              limitAmount: 37176.43,
              limitAmountCurrency: "BRL",
            },
          }),
          buildCreditCard({
            id: "card-2",
            name: "Gold",
            selectedBill: {
              dueDate: new Date("2026-04-22T12:00:00.000Z"),
              billTotalAmount: 300,
              billTotalAmountCurrency: "BRL",
            },
            normalizedLimit: {
              creditLineLimitType: "CREDITO_A_VISTA",
              consolidationType: "CONSOLIDADO",
              limitAmount: 5000,
              limitAmountCurrency: "BRL",
            },
          }),
        ]}
        isLoadingCreditCards={false}
        showTransactions={false}
      />
    );

    expect(screen.getByText("Fatura total")).toBeInTheDocument();
    expect(screen.getByText("R$ 1.500,00")).toBeInTheDocument();
    expect(screen.getByText("R$ 37.176,43")).toBeInTheDocument();
    expect(screen.getByText("20/04/2026")).toBeInTheDocument();
  });

  it('renders "N/A" for bill amount and due date when selectedBill is null', () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            selectedBill: null,
            normalizedLimit: {
              creditLineLimitType: "CREDITO_A_VISTA",
              consolidationType: "CONSOLIDADO",
              limitAmount: 2500,
              limitAmountCurrency: "BRL",
            },
          }),
        ]}
        isLoadingCreditCards={false}
        showTransactions={false}
      />
    );

    expect(screen.getAllByText("N/A")).toHaveLength(2);
    expect(screen.getByText("R$ 2.500,00")).toBeInTheDocument();
  });

  it("renders loading, empty, error and success states from the injected statement hook", () => {
    const creditCards = [buildCreditCard()];

    const { rerender } = render(
      <CreditCardsOverview
        creditCards={creditCards}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={() =>
          buildStatementHookResult({
            isLoadingTransactions: true,
            isFetchedTransactions: false,
          })
        }
      />
    );

    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);

    rerender(
      <CreditCardsOverview
        creditCards={creditCards}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={() =>
          buildStatementHookResult({
            errorTransactions: new Error("boom"),
          })
        }
      />
    );

    expect(
      screen.getByText("Não foi possível carregar o extrato deste cartão.")
    ).toBeInTheDocument();

    rerender(
      <CreditCardsOverview
        creditCards={creditCards}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={() =>
          buildStatementHookResult()
        }
      />
    );

    expect(
      screen.getByText("Nenhuma transação visível até hoje para este cartão.")
    ).toBeInTheDocument();

    rerender(
      <CreditCardsOverview
        creditCards={creditCards}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={() =>
          buildStatementHookResult({
            transactions: [buildTransaction({ name: "Compra parcelada" })],
            hasMore: true,
          })
        }
      />
    );

    expect(
      screen.getByText("Statement list: Compra parcelada / hasMore:true")
    ).toBeInTheDocument();
  });

  it("uses the selected card id when invoking the injected statement hook", () => {
    const hookSpy = jest.fn(() => buildStatementHookResult());

    render(
      <CreditCardsOverview
        creditCards={[buildCreditCard({ id: "selected-card" })]}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={hookSpy}
      />
    );

    expect(hookSpy).toHaveBeenCalledWith("selected-card");
  });
});
