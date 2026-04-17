import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import { formatBrazilDate } from "@/lib/date-utils";
import { RecentTransactionsList } from "@/components/recent-transactions-list";

const mockUseVirtualizer = jest.fn(({ count }: { count: number }) => ({
  getVirtualItems: () =>
    Array.from({ length: count }, (_, index) => ({
      index,
      size: 80,
      start: index * 80,
    })),
  getTotalSize: () => count * 80,
}));

jest.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: (options: { count: number }) => mockUseVirtualizer(options),
}));

const buildTransaction = (
  overrides: Partial<SerializedTransaction>
): SerializedTransaction => ({
  id: overrides.id ?? "tx",
  name: overrides.name ?? "Test",
  type: overrides.type ?? "PIX",
  paymentType: overrides.paymentType ?? "PIX",
  creditDebitType: overrides.creditDebitType ?? "CREDITO",
  amount: overrides.amount ?? 0,
  currency: overrides.currency ?? "BRL",
  brazilianAmount: overrides.brazilianAmount ?? overrides.amount ?? 0,
  originalAmount: overrides.originalAmount ?? overrides.amount ?? 0,
  originalCurrency: overrides.originalCurrency ?? "BRL",
  category: overrides.category ?? undefined,
  sourceType: overrides.sourceType ?? undefined,
  isManual: overrides.isManual ?? undefined,
  manualTransactionId: overrides.manualTransactionId ?? undefined,
  dateTime: overrides.dateTime ?? new Date().toISOString(),
  accountId: overrides.accountId ?? "account",
  category: overrides.category ?? undefined,
  installment: overrides.installment ?? null,
  counterparty: overrides.counterparty ?? undefined,
  ...overrides,
});

describe("RecentTransactionsList", () => {
  beforeAll(() => {
    jest.useFakeTimers({ legacyFakeTimers: false });
    jest.setSystemTime(new Date("2025-12-15T00:00:00Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  it("renders dividers for Brazil-localized days", () => {
    const transactions = [
      buildTransaction({
        id: "tx1",
        dateTime: "2025-12-01T03:00:00Z",
      }),
      buildTransaction({
        id: "tx2",
        dateTime: "2025-12-01T22:30:00Z",
      }),
      buildTransaction({
        id: "tx3",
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

    render(<RecentTransactionsList transactions={transactions} />);

    expect(
      screen.getByText(formatDivider(new Date(transactions[0].dateTime)))
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatDivider(new Date(transactions[2].dateTime)))
    ).toBeInTheDocument();
  });

  it("skips invalid transaction dates", () => {
    render(
      <RecentTransactionsList
        transactions={[
          buildTransaction({
            id: "valid",
            name: "valid",
            dateTime: "2025-12-01T03:00:00Z",
          }),
          buildTransaction({
            id: "invalid",
            name: "invalid",
            dateTime: "not-a-date",
          }),
        ]}
      />
    );

    expect(screen.getByText("valid")).toBeInTheDocument();
    expect(screen.queryByText("invalid")).not.toBeInTheDocument();
  });

  it("renders installment labels when present", () => {
    render(
      <RecentTransactionsList
        transactions={[
          buildTransaction({
            id: "installment",
            name: "Compra parcelada",
            dateTime: "2025-12-01T03:00:00Z",
            installment: {
              current: 2,
              total: 6,
              label: "2/6",
            },
          }),
        ]}
      />
    );

    expect(screen.getByText("Compra parcelada")).toBeInTheDocument();
    expect(screen.getByText(/2\/6/)).toBeInTheDocument();
  });
});
