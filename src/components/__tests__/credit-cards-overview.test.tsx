import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";

jest.mock("@/hooks/use-credit-cards", () => ({
  useCreditCards: () => ({
    creditCards: [],
    isLoadingCreditCards: false,
  }),
}));

jest.mock("@/hooks/use-credit-card-transactions", () => ({
  useCreditCardTransactions: () => ({
    transactions: [],
  }),
}));

jest.mock("@/components/bank-logo", () => ({
  BankLogo: () => <div data-testid="bank-logo" />,
}));

jest.mock("@/components/credit-card-network-logo", () => ({
  CreditCardNetworkLogo: () => <div data-testid="network-logo" />,
}));

jest.mock("@/components/recent-transactions-list", () => ({
  RecentTransactionsList: () => <div data-testid="recent-transactions-list" />,
}));

jest.mock("@/components/ui/carousel", () => ({
  Carousel: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CarouselContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CarouselItem: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CarouselPrevious: () => null,
  CarouselNext: () => null,
}));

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

describe("CreditCardsOverview", () => {
  it("uses canonical selected bill and normalized limit values", () => {
    render(
      <CreditCardsOverview
        creditCards={[
          buildCreditCard({
            id: "card-1",
            name: "Ultraviolet",
            selectedBill: {
              id: "bill-1",
              billId: "bill-1",
              dueDate: new Date("2026-04-20T12:00:00.000Z"),
              billTotalAmount: 1200,
              billTotalAmountCurrency: "BRL",
              billMinimumAmount: 200,
              billMinimumAmountCurrency: "BRL",
              isInstalment: false,
            },
            normalizedLimit: {
              id: "limit-1",
              creditLineLimitType: "CREDITO_A_VISTA",
              consolidationType: "CONSOLIDADO",
              identificationNumber: "pm-1",
              lineName: "Limite total",
              lineNameAdditionalInfo: null,
              isLimitFlexible: false,
              limitAmount: 37176.43,
              limitAmountCurrency: "BRL",
              limitAmountReason: null,
              usedAmount: 1000,
              usedAmountCurrency: "BRL",
              availableAmount: 36176.43,
              availableAmountCurrency: "BRL",
              customizedLimitAmount: null,
              customizedLimitAmountCurrency: null,
            },
          }),
          buildCreditCard({
            id: "card-2",
            name: "Gold",
            selectedBill: {
              id: "bill-2",
              billId: "bill-2",
              dueDate: new Date("2026-04-22T12:00:00.000Z"),
              billTotalAmount: 300,
              billTotalAmountCurrency: "BRL",
              billMinimumAmount: 50,
              billMinimumAmountCurrency: "BRL",
              isInstalment: false,
            },
            normalizedLimit: {
              id: "limit-2",
              creditLineLimitType: "CREDITO_A_VISTA",
              consolidationType: "CONSOLIDADO",
              identificationNumber: "pm-2",
              lineName: "Limite total",
              lineNameAdditionalInfo: null,
              isLimitFlexible: false,
              limitAmount: 5000,
              limitAmountCurrency: "BRL",
              limitAmountReason: null,
              usedAmount: 200,
              usedAmountCurrency: "BRL",
              availableAmount: 4800,
              availableAmountCurrency: "BRL",
              customizedLimitAmount: null,
              customizedLimitAmountCurrency: null,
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
});
