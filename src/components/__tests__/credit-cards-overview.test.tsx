import "@testing-library/jest-dom";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";
import type { SerializedTransaction } from "@/lib/serializers/transaction";

const scrollIntoViewMock = jest.fn();

function getSummaryAmount(value: string) {
  return screen.getByText((content, element) => {
    return (
      content === value &&
      element?.tagName === "SPAN" &&
      element.className.includes("text-[30px]")
    );
  });
}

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

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

jest.mock("@/components/credit-card-statement-list", () => ({
  CreditCardStatementList: ({
    transactions,
    hasMore,
    errorMessage,
  }: {
    transactions: SerializedTransaction[];
    hasMore: boolean;
    errorMessage?: string | null;
  }) => (
    <div>
      Statement list: {transactions.map(tx => tx.name).join(", ")} / hasMore:
      {String(hasMore)}
      {errorMessage ? ` / error:${errorMessage}` : ""}
    </div>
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
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      value: scrollIntoViewMock,
      configurable: true,
    });
  });

  beforeEach(() => {
    scrollIntoViewMock.mockClear();
  });

  it("uses canonical selected bill and normalized limit values", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            name: "Ultraviolet",
            creditCardNetwork: "MASTERCARD",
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
            creditCardNetwork: "VISA",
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
    expect(getSummaryAmount("R$ 1.500,00")).toBeInTheDocument();
    expect(screen.getByText("Mastercard")).toBeInTheDocument();
    expect(screen.getByText(/Vence\s+20\/04/)).toBeInTheDocument();
    expect(screen.getByText(/Limite\s+R\$\s?37\.176,43/)).toBeInTheDocument();
    expect(screen.getAllByTestId("bank-logo")[0].parentElement).toHaveClass(
      "bg-[#f2f4f7]"
    );
  });

  it("always prefers creditCardNetwork for the selector label", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            name: "Ultraviolet",
            creditCardNetwork: "MASTERCARD",
            networkAdditionalInfo: "NA",
            selectedBill: {
              dueDate: new Date("2026-04-20T12:00:00.000Z"),
              billTotalAmount: 1200,
              billTotalAmountCurrency: "BRL",
            },
          }),
        ]}
        isLoadingCreditCards={false}
        showTransactions={false}
      />
    );

    expect(screen.getByText("Mastercard")).toBeInTheDocument();
    expect(screen.queryByText("Na")).not.toBeInTheDocument();
  });

  it("falls back to the visible card set when the selected ids are stale after a scope change", () => {
    const hookSpy = jest.fn((cardIds: string[]) =>
      buildStatementHookResult({
        transactions: cardIds.map(cardId =>
          buildTransaction({
            id: `tx-${cardId}`,
            name: `Compra ${cardId}`,
            accountId: cardId,
          })
        ),
      })
    );

    const { rerender } = render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({ id: "old-1", name: "Old 1" }),
          buildCreditCard({ id: "old-2", name: "Old 2" }),
        ]}
        accountSelectionScopeKey="scope-a"
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={hookSpy}
      />
    );

    rerender(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({ id: "new-1", name: "New 1" }),
          buildCreditCard({ id: "new-2", name: "New 2" }),
        ]}
        accountSelectionScopeKey="scope-b"
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={hookSpy}
      />
    );

    expect(hookSpy).toHaveBeenLastCalledWith(["new-1", "new-2"], {
      enabled: true,
      limit: 20,
    });
  });

  it("renders the fallback label with the proper accent when the network is missing", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            creditCardNetwork: "",
          }),
        ]}
        isLoadingCreditCards={false}
        showTransactions={false}
      />
    );

    expect(
      screen.getByRole("button", { name: /Cartão de crédito/ })
    ).toBeInTheDocument();
    expect(screen.getByText("Cartão de crédito")).toBeInTheDocument();
  });

  it("renders the selector cards in a single column layout", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            creditCardNetwork: "MASTERCARD",
          }),
          buildCreditCard({
            id: "card-2",
            creditCardNetwork: "VISA",
          }),
          buildCreditCard({
            id: "card-3",
            creditCardNetwork: "ELO",
          }),
        ]}
        isLoadingCreditCards={false}
        showTransactions={false}
      />
    );

    expect(screen.getByTestId("credit-card-selector-list")).toHaveClass(
      "grid-cols-1"
    );
    expect(screen.getByTestId("credit-card-selector-list")).not.toHaveClass(
      "md:grid-cols-2"
    );
    expect(screen.getByTestId("credit-card-selector-list")).not.toHaveClass(
      "xl:grid-cols-3"
    );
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

    expect(screen.getAllByText("N/A")).toHaveLength(1);
    expect(screen.getByText(/Vence\s+N\/A/)).toBeInTheDocument();
    expect(screen.getByText(/Limite\s+R\$\s?2\.500,00/)).toBeInTheDocument();
  });

  it("keeps all cards selected by default and toggles selection like the accounts selector", () => {
    const cards = [
      buildCreditCard({
        id: "card-1",
        name: "Card 1",
        creditCardNetwork: "MASTERCARD",
        selectedBill: {
          dueDate: new Date("2026-04-20T12:00:00.000Z"),
          billTotalAmount: 1200,
          billTotalAmountCurrency: "BRL",
        },
      }),
      buildCreditCard({
        id: "card-2",
        name: "Card 2",
        creditCardNetwork: "VISA",
        selectedBill: {
          dueDate: new Date("2026-04-22T12:00:00.000Z"),
          billTotalAmount: 300,
          billTotalAmountCurrency: "BRL",
        },
      }),
      buildCreditCard({
        id: "card-3",
        name: "Card 3",
        creditCardNetwork: "ELO",
        selectedBill: {
          dueDate: new Date("2026-04-25T12:00:00.000Z"),
          billTotalAmount: 150,
          billTotalAmountCurrency: "BRL",
        },
      }),
    ];

    const hookSpy = jest.fn((cardIds: string[]) =>
      buildStatementHookResult({
        transactions: cardIds.map(cardId =>
          buildTransaction({
            id: `tx-${cardId}`,
            name: `Compra ${cardId}`,
            accountId: cardId,
          })
        ),
      })
    );

    render(
      <CreditCardsOverview
        creditCards={cards}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={hookSpy}
      />
    );

    expect(getSummaryAmount("R$ 1.650,00")).toBeInTheDocument();
    expect(hookSpy).toHaveBeenLastCalledWith(["card-1", "card-2", "card-3"], {
      enabled: true,
      limit: 20,
    });

    const card1 = screen.getByRole("button", { name: /Mastercard/ });
    const card2 = screen.getByRole("button", { name: /Visa/ });
    const card3 = screen.getByRole("button", { name: /Elo/ });

    expect(card1).toHaveAttribute("aria-pressed", "true");
    expect(card2).toHaveAttribute("aria-pressed", "true");
    expect(card3).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText(
        "Statement list: Compra card-1, Compra card-2, Compra card-3 / hasMore:false"
      )
    ).toBeInTheDocument();

    fireEvent.click(card1);

    expect(getSummaryAmount("R$ 1.200,00")).toBeInTheDocument();
    expect(card1).toHaveAttribute("aria-pressed", "true");
    expect(card2).toHaveAttribute("aria-pressed", "false");
    expect(card3).toHaveAttribute("aria-pressed", "false");
    expect(hookSpy).toHaveBeenLastCalledWith(["card-1"], {
      enabled: true,
      limit: 20,
    });
    expect(
      screen.getByText("Statement list: Compra card-1 / hasMore:false")
    ).toBeInTheDocument();

    fireEvent.click(card2);

    expect(getSummaryAmount("R$ 1.500,00")).toBeInTheDocument();
    expect(card1).toHaveAttribute("aria-pressed", "true");
    expect(card2).toHaveAttribute("aria-pressed", "true");
    expect(card3).toHaveAttribute("aria-pressed", "false");
    expect(hookSpy).toHaveBeenLastCalledWith(["card-1", "card-2"], {
      enabled: true,
      limit: 20,
    });
    expect(
      screen.getByText(
        "Statement list: Compra card-1, Compra card-2 / hasMore:false"
      )
    ).toBeInTheDocument();
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    fireEvent.click(card2);

    expect(getSummaryAmount("R$ 1.200,00")).toBeInTheDocument();
    expect(card1).toHaveAttribute("aria-pressed", "true");
    expect(card2).toHaveAttribute("aria-pressed", "false");
    expect(card3).toHaveAttribute("aria-pressed", "false");
    expect(hookSpy).toHaveBeenLastCalledWith(["card-1"], {
      enabled: true,
      limit: 20,
    });

    fireEvent.click(card1);

    expect(getSummaryAmount("R$ 1.200,00")).toBeInTheDocument();
    expect(card1).toHaveAttribute("aria-pressed", "true");
    expect(card2).toHaveAttribute("aria-pressed", "false");
    expect(card3).toHaveAttribute("aria-pressed", "false");
    expect(hookSpy).toHaveBeenLastCalledWith(["card-1"], {
      enabled: true,
      limit: 20,
    });
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it("orders cards by descending bill amount and keeps cards without a bill at the end", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            name: "Mercado Pago",
            creditCardNetwork: "ELO",
            selectedBill: {
              dueDate: new Date("2026-04-19T12:00:00.000Z"),
              billTotalAmount: 0,
              billTotalAmountCurrency: "BRL",
            },
          }),
          buildCreditCard({
            id: "card-2",
            name: "Ultraviolet Black",
            creditCardNetwork: "MASTERCARD",
            selectedBill: {
              dueDate: new Date("2026-04-25T12:00:00.000Z"),
              billTotalAmount: 5861.6,
              billTotalAmountCurrency: "BRL",
            },
          }),
          buildCreditCard({
            id: "card-3",
            name: "Ourocard",
            creditCardNetwork: "VISA",
            selectedBill: null,
          }),
        ]}
        isLoadingCreditCards={false}
        showTransactions={false}
      />
    );

    const buttons = screen.getAllByRole("button");

    expect(buttons[0]).toHaveAttribute(
      "aria-label",
      expect.stringMatching(/Mastercard/)
    );
    expect(buttons[1]).toHaveAttribute(
      "aria-label",
      expect.stringMatching(/Elo/)
    );
    expect(buttons[2]).toHaveAttribute(
      "aria-label",
      expect.stringMatching(/Visa/)
    );
  });

  it("surfaces loading, empty, error and success states from the injected statement hook", () => {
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
      screen.getByText(
        "Não foi possível carregar o extrato do cartão selecionado."
      )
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
      screen.getByText(
        "Nenhuma transação visível até hoje para o cartão selecionado."
      )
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

    rerender(
      <CreditCardsOverview
        creditCards={creditCards}
        isLoadingCreditCards={false}
        useCreditCardStatementTransactionsHook={() =>
          buildStatementHookResult({
            transactions: [buildTransaction({ name: "Compra carregada" })],
            errorTransactions: new Error("boom"),
          })
        }
      />
    );

    expect(
      screen.getByText(
        "Statement list: Compra carregada / hasMore:false / error:Não foi possível carregar mais transações do cartão selecionado."
      )
    ).toBeInTheDocument();
  });

  it("resets to all visible cards when the selection scope changes", () => {
    const hookSpy = jest.fn((cardIds: string[]) =>
      buildStatementHookResult({
        transactions: cardIds.map(cardId =>
          buildTransaction({
            id: `tx-${cardId}`,
            name: `Compra ${cardId}`,
            accountId: cardId,
          })
        ),
      })
    );

    const { rerender } = render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            name: "Card 1",
            creditCardNetwork: "MASTERCARD",
            selectedBill: {
              dueDate: new Date("2026-04-20T12:00:00.000Z"),
              billTotalAmount: 1200,
              billTotalAmountCurrency: "BRL",
            },
          }),
          buildCreditCard({
            id: "card-2",
            name: "Card 2",
            creditCardNetwork: "VISA",
            selectedBill: {
              dueDate: new Date("2026-04-22T12:00:00.000Z"),
              billTotalAmount: 300,
              billTotalAmountCurrency: "BRL",
            },
          }),
        ]}
        isLoadingCreditCards={false}
        accountSelectionScopeKey="user-a"
        useCreditCardStatementTransactionsHook={hookSpy}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Mastercard/ }));

    expect(hookSpy).toHaveBeenLastCalledWith(["card-1"], {
      enabled: true,
      limit: 20,
    });

    rerender(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-3",
            name: "Card 3",
            creditCardNetwork: "ELO",
            selectedBill: {
              dueDate: new Date("2026-04-25T12:00:00.000Z"),
              billTotalAmount: 500,
              billTotalAmountCurrency: "BRL",
            },
          }),
          buildCreditCard({
            id: "card-4",
            name: "Card 4",
            creditCardNetwork: "HIPERCARD",
            selectedBill: {
              dueDate: new Date("2026-04-27T12:00:00.000Z"),
              billTotalAmount: 700,
              billTotalAmountCurrency: "BRL",
            },
          }),
        ]}
        isLoadingCreditCards={false}
        accountSelectionScopeKey="user-b"
        useCreditCardStatementTransactionsHook={hookSpy}
      />
    );

    expect(hookSpy).toHaveBeenLastCalledWith(["card-4", "card-3"], {
      enabled: true,
      limit: 20,
    });
    expect(getSummaryAmount("R$ 1.200,00")).toBeInTheDocument();
  });
});
