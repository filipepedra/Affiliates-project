import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CreditCardStatementList } from "@/components/credit-card-statement-list";
import type { SerializedTransaction } from "@/lib/serializers/transaction";

const observeMock = jest.fn();
const disconnectMock = jest.fn();
let intersectionCallback: IntersectionObserverCallback | null = null;

beforeEach(() => {
  observeMock.mockClear();
  disconnectMock.mockClear();
  intersectionCallback = null;

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = "320px 0px";
    readonly thresholds = [0];

    constructor(callback: IntersectionObserverCallback) {
      intersectionCallback = callback;
    }

    disconnect() {
      disconnectMock();
    }

    observe(target: Element) {
      observeMock(target);
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }

    unobserve() {
      return undefined;
    }
  }

  Object.defineProperty(window, "IntersectionObserver", {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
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

describe("CreditCardStatementList", () => {
  it("renders carregar mais when there are more pages and triggers fetch on click", async () => {
    const fetchNextPage = jest.fn().mockResolvedValue(undefined);

    render(
      <CreditCardStatementList
        transactions={[buildTransaction({ name: "Compra parcelada" })]}
        hasMore
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />
    );

    expect(screen.getByText("Compra parcelada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));

    await waitFor(() => {
      expect(fetchNextPage).toHaveBeenCalledTimes(1);
    });
  });

  it("autoloads when the footer sentinel intersects", async () => {
    const fetchNextPage = jest.fn().mockResolvedValue(undefined);

    render(
      <CreditCardStatementList
        transactions={[buildTransaction({ name: "Compra 1" })]}
        hasMore
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />
    );

    expect(observeMock).toHaveBeenCalled();
    expect(intersectionCallback).not.toBeNull();

    intersectionCallback?.(
      [
        {
          isIntersecting: true,
          target: screen.getByTestId("credit-card-statement-sentinel"),
        } as unknown as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver
    );

    await waitFor(() => {
      expect(fetchNextPage).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps existing rows visible while loading the next page", () => {
    render(
      <CreditCardStatementList
        transactions={[buildTransaction({ name: "Compra contínua" })]}
        hasMore
        isFetchingNextPage
        fetchNextPage={jest.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByText("Compra contínua")).toBeInTheDocument();
    expect(
      screen.getByText("Carregando mais transações...")
    ).toBeInTheDocument();
  });

  it("does not recreate the observer just because pagination enters a loading state", () => {
    const fetchNextPage = jest.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <CreditCardStatementList
        transactions={[buildTransaction({ name: "Compra contínua" })]}
        hasMore
        isFetchingNextPage={false}
        fetchNextPage={fetchNextPage}
      />
    );

    expect(observeMock).toHaveBeenCalledTimes(1);
    expect(disconnectMock).not.toHaveBeenCalled();

    rerender(
      <CreditCardStatementList
        transactions={[buildTransaction({ name: "Compra contínua" })]}
        hasMore
        isFetchingNextPage
        fetchNextPage={fetchNextPage}
      />
    );

    expect(observeMock).toHaveBeenCalledTimes(1);
    expect(disconnectMock).not.toHaveBeenCalled();
  });

  it("shows only statement metadata and does not render a fabricated time", () => {
    render(
      <CreditCardStatementList
        transactions={[
          buildTransaction({
            name: "Compra parcelada",
            dateTime: "2026-04-10T00:00:00.000Z",
            installment: {
              current: 2,
              total: 3,
              label: "2/3",
            },
            paymentType: "A_PRAZO",
          }),
        ]}
        hasMore={false}
        isFetchingNextPage={false}
        fetchNextPage={jest.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByText("2/3 • A prazo")).toBeInTheDocument();
    expect(screen.queryByText("21:00")).not.toBeInTheDocument();
  });

  it("keeps the footer visible to surface pagination errors with loaded rows", () => {
    render(
      <CreditCardStatementList
        transactions={[buildTransaction({ name: "Compra contínua" })]}
        hasMore={false}
        isFetchingNextPage={false}
        fetchNextPage={jest.fn().mockResolvedValue(undefined)}
        errorMessage="Não foi possível carregar mais transações do cartão selecionado."
      />
    );

    expect(screen.getByText("Compra contínua")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Não foi possível carregar mais transações do cartão selecionado."
      )
    ).toBeInTheDocument();
  });

  it("shows original foreign-currency amounts when available", () => {
    render(
      <CreditCardStatementList
        transactions={[
          buildTransaction({
            name: "Compra internacional",
            amount: 275,
            brazilianAmount: 275,
            originalAmount: 50,
            originalCurrency: "USD",
          }),
        ]}
        hasMore={false}
        isFetchingNextPage={false}
        fetchNextPage={jest.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByText("Orig: US$ 50,00")).toBeInTheDocument();
  });

  it("ignores transactions with invalid dates instead of crashing", () => {
    render(
      <CreditCardStatementList
        transactions={[
          buildTransaction({
            id: "invalid",
            name: "Inválida",
            dateTime: "nope",
          }),
          buildTransaction({ id: "valid", name: "Válida" }),
        ]}
        hasMore={false}
        isFetchingNextPage={false}
        fetchNextPage={jest.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.queryByText("Inválida")).not.toBeInTheDocument();
    expect(screen.getByText("Válida")).toBeInTheDocument();
  });

  it("shows the year in date dividers for transactions outside the current year", () => {
    render(
      <CreditCardStatementList
        transactions={[
          buildTransaction({
            id: "old-year",
            name: "Compra antiga",
            dateTime: "2020-04-10T00:00:00.000Z",
          }),
        ]}
        hasMore={false}
        isFetchingNextPage={false}
        fetchNextPage={jest.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByText(/2020/)).toBeInTheDocument();
  });
});
