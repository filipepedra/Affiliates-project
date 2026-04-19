import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { AccountTransactionsList } from "@/components/finances/account-transactions-list";
import type { SerializedTransaction } from "@/lib/serializers/transaction";
import { formatBrazilDate } from "@/lib/date-utils";

const observe = jest.fn();
const disconnect = jest.fn();

class MockIntersectionObserver {
  observe = observe;
  disconnect = disconnect;
}

const buildTransaction = (
  overrides: Partial<SerializedTransaction> = {}
): SerializedTransaction => ({
  id: overrides.id ?? "tx",
  accountId: overrides.accountId ?? "account-1",
  name: overrides.name ?? "Transferencia enviada",
  type: overrides.type ?? "PIX",
  paymentType: overrides.paymentType ?? "PIX",
  amount: overrides.amount ?? 120.5,
  currency: overrides.currency ?? "BRL",
  brazilianAmount: overrides.brazilianAmount,
  originalAmount: overrides.originalAmount,
  originalCurrency: overrides.originalCurrency,
  category: overrides.category,
  sourceType: overrides.sourceType,
  isManual: overrides.isManual,
  manualTransactionId: overrides.manualTransactionId,
  installment: overrides.installment ?? null,
  creditDebitType: overrides.creditDebitType ?? "DEBITO",
  dateTime: overrides.dateTime ?? "2025-12-01T12:00:00Z",
  counterparty: overrides.counterparty,
});

describe("AccountTransactionsList", () => {
  beforeAll(() => {
    jest.useFakeTimers({ legacyFakeTimers: false });
    jest.setSystemTime(new Date("2025-12-15T00:00:00Z"));
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: MockIntersectionObserver,
    });
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    observe.mockClear();
    disconnect.mockClear();
  });

  it("renders dividers for Brazil-localized days", () => {
    const transactions = [
      buildTransaction({
        id: "tx-1",
        dateTime: "2025-12-01T03:00:00Z",
      }),
      buildTransaction({
        id: "tx-2",
        dateTime: "2025-12-01T22:30:00Z",
      }),
      buildTransaction({
        id: "tx-3",
        dateTime: "2025-12-02T01:00:00Z",
      }),
    ];

    const currentYear = Number(formatBrazilDate(new Date(), "yyyy"));
    const formatDivider = (date: Date) => {
      const showYear = Number(formatBrazilDate(date, "yyyy")) !== currentYear;
      return formatBrazilDate(
        date,
        `EEEE, d 'de' MMMM${showYear ? " 'de' yyyy" : ""}`
      );
    };

    render(
      <AccountTransactionsList
        transactions={transactions}
        isInitialLoading={false}
        isFetchingNextPage={false}
        hasMore={false}
        onLoadMore={jest.fn()}
      />
    );

    expect(
      screen.getByText(formatDivider(new Date(transactions[0].dateTime)))
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatDivider(new Date(transactions[2].dateTime)))
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Transferencia enviada/i)).toHaveLength(3);
  });

  it("keeps the load more action available when more pages exist", () => {
    const onLoadMore = jest.fn();

    render(
      <AccountTransactionsList
        transactions={[
          buildTransaction({
            originalAmount: 25,
            originalCurrency: "USD",
          }),
        ]}
        isInitialLoading={false}
        isFetchingNextPage={false}
        hasMore
        onLoadMore={onLoadMore}
        errorMessage="Erro ao buscar próxima página."
      />
    );

    expect(
      screen.getByText(content =>
        content.replace(/\s+/g, " ").includes("Orig: US$ 25,00")
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Erro ao buscar próxima página.")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));

    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("keeps the same observer alive when only the transaction list grows", () => {
    const onLoadMore = jest.fn();
    const { rerender, unmount } = render(
      <AccountTransactionsList
        transactions={[buildTransaction({ id: "tx-1" })]}
        isInitialLoading={false}
        isFetchingNextPage={false}
        hasMore
        onLoadMore={onLoadMore}
      />
    );

    expect(observe).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();

    rerender(
      <AccountTransactionsList
        transactions={[
          buildTransaction({ id: "tx-1" }),
          buildTransaction({ id: "tx-2" }),
        ]}
        isInitialLoading={false}
        isFetchingNextPage={false}
        hasMore
        onLoadMore={onLoadMore}
      />
    );

    expect(observe).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();

    unmount();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
