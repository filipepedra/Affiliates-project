import "@testing-library/jest-dom";
import React from "react";
import { render, fireEvent, screen } from "@testing-library/react";
import { FinancesView } from "@/components/finances/FinancesView";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import type { CategoryTransaction } from "@/hooks/use-category-transactions";
import type { UserSplitInfo } from "@/lib/api";

const categoryTransactionListSpy = jest.fn();

jest.mock("@/components/category-transaction-list", () => ({
  CategoryTransactionList: (props: { transactions: CategoryTransaction[] }) => {
    categoryTransactionListSpy(props);
    return <div data-testid="category-transaction-list" />;
  },
}));

jest.mock("@/components/category-list", () => ({
  CategoryList: ({ categories, onCategoryClick }: any) => (
    <div>
      {categories?.map((category: any) => (
        <button
          key={category.name}
          type="button"
          onClick={() => onCategoryClick(category.name)}
        >
          {category.name}
        </button>
      ))}
    </div>
  ),
  getCategoryColors: () => ({ backgroundColor: "#fff", progressColor: "#000" }),
  getCategoryIcon: () => () => null,
}));

jest.mock("@/components/monthly-analysis", () => ({
  MonthlyAnalysis: () => <div data-testid="monthly-analysis" />,
}));

jest.mock("@/components/finances/SplitModeToggle", () => ({
  SplitModeToggle: ({ onChange }: { onChange: (mode: string) => void }) => (
    <div>
      <button type="button" onClick={() => onChange("shared")}>
        shared
      </button>
      <button type="button" onClick={() => onChange("mine-and-shared")}>
        mine-and-shared
      </button>
    </div>
  ),
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DrawerTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerClose: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/empty-state", () => ({
  EmptyState: ({ titleText }: { titleText: string }) => <div>{titleText}</div>,
}));

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

jest.mock("@/components/credit-cards-overview", () => ({
  CreditCardsOverview: () => <div data-testid="credit-cards-overview" />,
}));

jest.mock("@/components/recent-transactions-list", () => ({
  RecentTransactionsList: () => <div data-testid="recent-transactions" />,
}));

jest.mock("@/components/bank-logo", () => ({
  BankLogo: () => <div data-testid="bank-logo" />,
}));

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => ({ user: { monthStartDay: 1 } }),
}));

jest.mock("@/hooks/use-initial-month", () => ({
  useInitialMonth: () => [0, jest.fn()],
}));

const buildSplit = (overrides: Partial<UserSplitInfo> = {}): UserSplitInfo => ({
  id: overrides.id ?? "split-1",
  groupId: overrides.groupId ?? "group-1",
  groupName: overrides.groupName ?? "Group",
  groupIcon: overrides.groupIcon ?? null,
  unifiedTransactionId: overrides.unifiedTransactionId ?? "txn-1",
  transactionName: overrides.transactionName ?? "Split Transaction",
  transactionDateTime:
    overrides.transactionDateTime ?? "2025-12-10T10:00:00Z",
  transactionDate: overrides.transactionDate ?? "2025-12-10",
  category: overrides.category ?? "Food",
  creditDebitType: overrides.creditDebitType ?? "DEBITO",
  totalAmountCents: overrides.totalAmountCents ?? 1234,
  userShareAmountCents: overrides.userShareAmountCents ?? 617,
  userShareBps: overrides.userShareBps ?? 5000,
  paidByCurrentUser: overrides.paidByCurrentUser ?? false,
  paidByUserId: overrides.paidByUserId ?? "user-1",
  participants: overrides.participants ?? [],
});

const buildTransaction = (
  overrides: Partial<CategoryTransaction> = {}
): CategoryTransaction => ({
  id: overrides.id ?? "txn-1",
  transactionName: overrides.transactionName ?? "Original Transaction",
  amount: overrides.amount ?? 12.34,
  dateTime: overrides.dateTime ?? "2025-12-10T10:00:00Z",
  transactionDateTime: overrides.transactionDateTime ?? "2025-12-10T10:00:00Z",
  category: overrides.category ?? "Food",
  creditDebitType: overrides.creditDebitType ?? "DEBITO",
});

describe("FinancesView split transaction merging", () => {
  let splits: UserSplitInfo[] = [];
  let rawExpenseCategoryTransactions: CategoryTransaction[] = [];
  let rawSelectedExpenseCategories: Array<{
    name: string;
    value: number;
    percentage: number;
  }> = [];

  const hooks = {
    useAccounts: () => ({ accounts: [] }),
    useCreditCards: () => ({ creditCards: [], isLoadingCreditCards: false }),
    useAllTransactions: () => ({ allTransactions: [] }),
    useUnifiedTransactions: () => ({
      data: {
        monthlyTotals: [{ month: "2025-12-01", total: 100, label: "Dez" }],
      },
    }),
    useUnifiedTransactionsForMonth: (
      type: "expenses" | "income",
      _monthIndex: number
    ) => ({
      data: type === "expenses" ? rawSelectedExpenseCategories : [],
    }),
    useCategoryTransactions: (
      type: "expenses" | "income",
      _monthIndex: number,
      _categoryName: string | null
    ) => ({
      transactions: type === "expenses" ? rawExpenseCategoryTransactions : [],
      monthlyAverage: 0,
      monthTotal: 0,
      monthlyData: [],
    }),
    useUserSplits: () => ({
      splits,
      splitsByTransactionId: Object.fromEntries(
        splits.map(split => [split.unifiedTransactionId, split])
      ),
      isLoading: false,
      hasSplits: splits.length > 0,
    }),
  };

  beforeAll(() => {
    jest.useFakeTimers({ legacyFakeTimers: false });
    jest.setSystemTime(new Date("2025-12-15T12:00:00Z"));
    window.scrollTo = jest.fn();
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    categoryTransactionListSpy.mockClear();
  });

  it("merges split transactions without duplicating unified ids", () => {
    splits = [
      buildSplit({
        id: "split-1",
        unifiedTransactionId: "txn-1",
        transactionName: "Split One",
      }),
      buildSplit({
        id: "split-2",
        unifiedTransactionId: "txn-2",
        transactionName: "Split Two",
        transactionDateTime: "2025-12-11T10:00:00Z",
        transactionDate: "2025-12-11",
        totalAmountCents: 500,
      }),
    ];

    rawExpenseCategoryTransactions = [
      buildTransaction({
        id: "txn-1",
        transactionName: "Original Txn",
      }),
    ];

    rawSelectedExpenseCategories = [
      { name: "Food", value: 12.34, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("shared"));
    fireEvent.click(screen.getByText("Food"));

    const lastCall =
      categoryTransactionListSpy.mock.calls[
        categoryTransactionListSpy.mock.calls.length - 1
      ]?.[0];
    expect(lastCall).toBeDefined();

    const transactionIds = lastCall.transactions.map(
      (transaction: CategoryTransaction) => transaction.id
    );
    expect(transactionIds).toEqual(expect.arrayContaining(["txn-1", "txn-2"]));
    expect(new Set(transactionIds).size).toBe(2);
  });

  it("includes uncategorized splits when the category is selected", () => {
    splits = [
      buildSplit({
        id: "split-uncat",
        unifiedTransactionId: "txn-3",
        transactionName: "Uncategorized Split",
        category: null,
      }),
    ];

    rawExpenseCategoryTransactions = [];
    rawSelectedExpenseCategories = [];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("shared"));
    fireEvent.click(screen.getByText(UNCATEGORIZED_LABEL));

    const lastCall =
      categoryTransactionListSpy.mock.calls[
        categoryTransactionListSpy.mock.calls.length - 1
      ]?.[0];
    expect(lastCall).toBeDefined();
    expect(
      lastCall.transactions.some(
        (transaction: CategoryTransaction) =>
          transaction.transactionName === "Uncategorized Split"
      )
    ).toBe(true);
  });
});
