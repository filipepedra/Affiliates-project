import "@testing-library/jest-dom";
import React from "react";
import { render, fireEvent, screen, within, act } from "@testing-library/react";
import {
  FinancesView,
  type FinancesViewHooks,
} from "@/components/finances/FinancesView";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import type { CategoryTransaction } from "@/hooks/use-category-transactions";
import type { UserSplitInfo } from "@/lib/api";

const categoryTransactionListSpy = jest.fn();
const accountTransactionsListSpy = jest.fn();
const monthlyAnalysisSpy = jest.fn();
const manualTransactionDrawerSpy = jest.fn();
let expenseMonthSetter = jest.fn();
let incomeMonthSetter = jest.fn();
let resultMonthSetter = jest.fn();

jest.mock("@/components/category-transaction-list", () => ({
  CategoryTransactionList: (props: { transactions: CategoryTransaction[] }) => {
    categoryTransactionListSpy(props);
    return <div data-testid="category-transaction-list" />;
  },
}));

jest.mock("@/components/finances/account-transactions-list", () => ({
  AccountTransactionsList: (props: Record<string, unknown>) => {
    accountTransactionsListSpy(props);
    return <div data-testid="account-transactions-list" />;
  },
}));

jest.mock("@/components/category-list", () => ({
  CategoryList: ({
    categories,
    onCategoryClick,
  }: {
    categories?: Array<{ name: string; value: number; percentage: number }>;
    onCategoryClick?: (categoryName: string) => void;
  }) => (
    <div>
      {categories?.map(category => (
        <button
          key={category.name}
          type="button"
          onClick={() => onCategoryClick?.(category.name)}
        >
          {category.name}
        </button>
      ))}
    </div>
  ),
}));

jest.mock("@/components/category-icon", () => ({
  CategoryIcon: () => <div data-testid="category-icon" />,
}));

jest.mock("@/lib/categories/category-style", () => ({
  getCategoryColors: () => ({ backgroundColor: "#fff", progressColor: "#000" }),
}));

jest.mock("@/components/monthly-analysis", () => ({
  MonthlyAnalysis: (props: Record<string, unknown>) => {
    monthlyAnalysisSpy(props);
    return <div data-testid="monthly-analysis" />;
  },
}));

jest.mock("@/components/manual-transaction-drawer", () => ({
  ManualTransactionDrawer: (props: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) => {
    manualTransactionDrawerSpy(props);
    return <div data-testid="manual-transaction-drawer" />;
  },
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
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

jest.mock("@/components/bank-logo", () => ({
  BankLogo: () => <div data-testid="bank-logo" />,
}));

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => ({ user: { monthStartDay: 1 } }),
}));

const buildSplit = (overrides: Partial<UserSplitInfo> = {}): UserSplitInfo => ({
  id: overrides.id ?? "split-1",
  groupId: overrides.groupId ?? "group-1",
  groupName: overrides.groupName ?? "Group",
  groupIcon: overrides.groupIcon ?? null,
  unifiedTransactionId: overrides.unifiedTransactionId ?? "txn-1",
  transactionName: overrides.transactionName ?? "Split Transaction",
  transactionDateTime: overrides.transactionDateTime ?? "2025-12-10T10:00:00Z",
  transactionDate: overrides.transactionDate ?? "2025-12-10",
  category: overrides.category === undefined ? "Food" : overrides.category,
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
  sourceType: overrides.sourceType ?? undefined,
  isManual: overrides.isManual ?? undefined,
  manualTransactionId: overrides.manualTransactionId ?? undefined,
});

describe("FinancesView split transaction merging", () => {
  let splits: UserSplitInfo[] = [];
  let accounts = [
    {
      id: "account-1",
      balance: { available: 100, automaticallyInvested: 0, total: 100 },
      organization: { logo: null },
      bankName: { shortName: "Banco 1", longName: "Banco 1" },
      branch: { code: "0001", number: "000123" },
    },
    {
      id: "account-2",
      balance: { available: 200, automaticallyInvested: 0, total: 200 },
      organization: { logo: null },
      bankName: { shortName: "Banco 2", longName: "Banco 2" },
      branch: { code: "0002", number: "000456" },
    },
  ];
  let rawExpenseCategoryTransactions: CategoryTransaction[] = [];
  let rawIncomeCategoryTransactions: CategoryTransaction[] = [];
  let rawSelectedExpenseCategories: Array<{
    name: string;
    value: number;
    percentage: number;
  }> = [];
  let rawSelectedIncomeCategories: Array<{
    name: string;
    value: number;
    percentage: number;
  }> = [];
  let rawExpenseMonthlyTotals: Array<{
    month: string;
    total: number;
    label: string;
  }> = [];
  let rawIncomeMonthlyTotals: Array<{
    month: string;
    total: number;
    label: string;
  }> = [];
  let expenseCategoryMonthlyData: Array<{
    date: string;
    total: number;
    label: string;
  }> = [];
  let incomeCategoryMonthlyData: Array<{
    date: string;
    total: number;
    label: string;
  }> = [];
  let incomeCategoryAvg = 0;
  let incomeCategoryMonthTotal = 0;
  let expenseIsLoading = false;
  let expenseIsError = false;
  let incomeIsLoading = false;
  let incomeIsError = false;
  let useAccountTransactionsCalls: Array<{
    accountIds: string[];
    options?: Record<string, unknown>;
  }> = [];
  let useUnifiedTransactionsCalls: Array<{
    type: "expenses" | "income";
    options?: Record<string, unknown>;
  }> = [];
  let useUnifiedTransactionsForMonthCalls: Array<{
    type: "expenses" | "income";
    monthIndex: number;
    options?: Record<string, unknown>;
  }> = [];
  let useCategoryTransactionsCalls: Array<{
    type: "expenses" | "income";
    monthIndex: number;
    categoryName: string | null;
    options?: Record<string, unknown>;
  }> = [];
  let useUserSplitsCalls: Array<{
    months?: number;
    options?: Record<string, unknown>;
  }> = [];
  let splitsIsLoading = false;
  let splitsIsError = false;

  const hooks: Partial<FinancesViewHooks> = {
    useAccounts: () =>
      ({
        accounts,
        isLoadingAccounts: false,
        errorAccounts: null,
      }) as unknown as ReturnType<FinancesViewHooks["useAccounts"]>,
    useCreditCards: () =>
      ({
        creditCards: [],
        isLoadingCreditCards: false,
      }) as unknown as ReturnType<FinancesViewHooks["useCreditCards"]>,
    useUnifiedTransactions: (type: "expenses" | "income", options) => {
      useUnifiedTransactionsCalls.push({
        type,
        options: options as Record<string, unknown> | undefined,
      });
      return {
        data: {
          monthlyTotals:
            type === "expenses"
              ? rawExpenseMonthlyTotals
              : rawIncomeMonthlyTotals,
        },
        isLoading: type === "expenses" ? expenseIsLoading : incomeIsLoading,
        isError: type === "expenses" ? expenseIsError : incomeIsError,
      } as unknown as ReturnType<FinancesViewHooks["useUnifiedTransactions"]>;
    },
    useUnifiedTransactionsForMonth: (
      type: "expenses" | "income",
      monthIndex,
      options
    ) => {
      useUnifiedTransactionsForMonthCalls.push({
        type,
        monthIndex,
        options: options as Record<string, unknown> | undefined,
      });
      return {
        data:
          type === "expenses"
            ? rawSelectedExpenseCategories
            : rawSelectedIncomeCategories,
      } as unknown as ReturnType<
        FinancesViewHooks["useUnifiedTransactionsForMonth"]
      >;
    },
    useAccountTransactions: (accountIds, options) => {
      useAccountTransactionsCalls.push({
        accountIds: [...accountIds],
        options: options as Record<string, unknown> | undefined,
      });
      return {
        transactions: [],
        pagination: {
          nextCursor: null,
          hasMore: false,
          limit: 20,
        },
        hasMore: false,
        isLoading: false,
        isFetchingNextPage: false,
        error: null,
        fetchNextPage: jest.fn(),
        refetch: jest.fn(),
      } as unknown as ReturnType<FinancesViewHooks["useAccountTransactions"]>;
    },
    useCategoryTransactions: (
      type: "expenses" | "income",
      monthIndex,
      categoryName,
      options
    ) => {
      useCategoryTransactionsCalls.push({
        type,
        monthIndex,
        categoryName,
        options: options as Record<string, unknown> | undefined,
      });
      return {
        transactions:
          type === "expenses"
            ? rawExpenseCategoryTransactions
            : rawIncomeCategoryTransactions,
        monthlyAverage: type === "expenses" ? 0 : incomeCategoryAvg,
        monthTotal: type === "expenses" ? 0 : incomeCategoryMonthTotal,
        monthlyData:
          type === "expenses"
            ? expenseCategoryMonthlyData
            : incomeCategoryMonthlyData,
      } as unknown as ReturnType<FinancesViewHooks["useCategoryTransactions"]>;
    },
    useUserSplits: (months, options) => {
      useUserSplitsCalls.push({
        months,
        options: options as Record<string, unknown> | undefined,
      });
      return {
        splits,
        splitsByTransactionId: Object.fromEntries(
          splits.map(split => [split.unifiedTransactionId, split])
        ),
        isLoading: splitsIsLoading,
        isError: splitsIsError,
      } as unknown as ReturnType<FinancesViewHooks["useUserSplits"]>;
    },
    useInitialMonth: (view: "expenses" | "income" | "result") =>
      ({
        expenses: [5, expenseMonthSetter],
        income: [5, incomeMonthSetter],
        result: [5, resultMonthSetter],
      })[view] as unknown as ReturnType<FinancesViewHooks["useInitialMonth"]>,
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
    accountTransactionsListSpy.mockClear();
    monthlyAnalysisSpy.mockClear();
    manualTransactionDrawerSpy.mockClear();
    expenseMonthSetter = jest.fn();
    incomeMonthSetter = jest.fn();
    resultMonthSetter = jest.fn();
    splits = [];
    rawExpenseCategoryTransactions = [];
    rawIncomeCategoryTransactions = [];
    rawSelectedExpenseCategories = [];
    rawSelectedIncomeCategories = [];
    rawExpenseMonthlyTotals = [
      { month: "2025-07-01", total: 0, label: "Jul" },
      { month: "2025-08-01", total: 0, label: "Ago" },
      { month: "2025-09-01", total: 0, label: "Set" },
      { month: "2025-10-01", total: 0, label: "Out" },
      { month: "2025-11-01", total: 0, label: "Nov" },
      { month: "2025-12-01", total: 100, label: "Dez" },
    ];
    rawIncomeMonthlyTotals = [
      { month: "2025-07-01", total: 0, label: "Jul" },
      { month: "2025-08-01", total: 0, label: "Ago" },
      { month: "2025-09-01", total: 0, label: "Set" },
      { month: "2025-10-01", total: 0, label: "Out" },
      { month: "2025-11-01", total: 0, label: "Nov" },
      { month: "2025-12-01", total: 200, label: "Dez" },
    ];
    expenseCategoryMonthlyData = [
      { date: "2025-07-01", total: 0, label: "Jul" },
      { date: "2025-08-01", total: 0, label: "Ago" },
      { date: "2025-09-01", total: 0, label: "Set" },
      { date: "2025-10-01", total: 0, label: "Out" },
      { date: "2025-11-01", total: 0, label: "Nov" },
      { date: "2025-12-01", total: 0, label: "Dez" },
    ];
    incomeCategoryMonthlyData = [
      { date: "2025-07-01", total: 0, label: "Jul" },
      { date: "2025-08-01", total: 0, label: "Ago" },
      { date: "2025-09-01", total: 0, label: "Set" },
      { date: "2025-10-01", total: 0, label: "Out" },
      { date: "2025-11-01", total: 0, label: "Nov" },
      { date: "2025-12-01", total: 0, label: "Dez" },
    ];
    incomeCategoryAvg = 0;
    incomeCategoryMonthTotal = 0;
    expenseIsLoading = false;
    expenseIsError = false;
    incomeIsLoading = false;
    incomeIsError = false;
    useUnifiedTransactionsCalls = [];
    useUnifiedTransactionsForMonthCalls = [];
    useCategoryTransactionsCalls = [];
    accounts = [
      {
        id: "account-1",
        balance: { available: 100, automaticallyInvested: 0, total: 100 },
        organization: { logo: null },
        bankName: { shortName: "Banco 1", longName: "Banco 1" },
        branch: { code: "0001", number: "000123" },
      },
      {
        id: "account-2",
        balance: { available: 200, automaticallyInvested: 0, total: 200 },
        organization: { logo: null },
        bankName: { shortName: "Banco 2", longName: "Banco 2" },
        branch: { code: "0002", number: "000456" },
      },
    ];
    useAccountTransactionsCalls = [];
    useUserSplitsCalls = [];
    splitsIsLoading = false;
    splitsIsError = false;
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
        category: "",
      }),
    ];

    rawExpenseCategoryTransactions = [];
    rawSelectedExpenseCategories = [];

    render(<FinancesView hooks={hooks} />);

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

  it("shows regular expenses even when the user has no splits", () => {
    rawExpenseCategoryTransactions = [
      buildTransaction({
        id: "txn-regular",
        transactionName: "Regular Transaction",
      }),
    ];

    rawSelectedExpenseCategories = [
      { name: "Food", value: 12.34, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    expect(screen.getByText("Food")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum gasto dividido")).not.toBeInTheDocument();
  });

  it("shows loading skeleton while combined splits are loading", () => {
    splitsIsLoading = true;
    rawSelectedExpenseCategories = [
      { name: "Food", value: 12.34, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Food")).not.toBeInTheDocument();
  });

  it("shows loading skeleton in Gastos while expense unified data loads", () => {
    expenseIsLoading = true;
    rawSelectedExpenseCategories = [
      { name: "Food", value: 12.34, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Food")).not.toBeInTheDocument();
  });

  it("shows an error state in Gastos when expense unified data fails", () => {
    expenseIsError = true;
    rawSelectedExpenseCategories = [
      { name: "Food", value: 12.34, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    expect(
      screen.getByText("Não foi possível carregar os gastos divididos agora.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Food")).not.toBeInTheDocument();
  });

  it("does not merge splits paid by current user into category drilldown", () => {
    splits = [
      buildSplit({
        id: "split-paid-by-me",
        unifiedTransactionId: "txn-paid-by-me",
        transactionName: "Should Not Appear",
        paidByCurrentUser: true,
      }),
    ];

    rawExpenseCategoryTransactions = [];
    rawSelectedExpenseCategories = [
      { name: "Food", value: 12.34, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);
    fireEvent.click(screen.getByText("Food"));

    const lastCall =
      categoryTransactionListSpy.mock.calls[
        categoryTransactionListSpy.mock.calls.length - 1
      ]?.[0];
    expect(lastCall).toBeDefined();
    expect(lastCall.transactions).toHaveLength(0);
  });

  it("expense aggregates are unaffected by credit splits", () => {
    splits = [
      buildSplit({
        id: "split-credit-only",
        unifiedTransactionId: "txn-credit-only",
        creditDebitType: "CREDITO",
      }),
    ];

    rawSelectedExpenseCategories = [
      { name: "Food", value: 100, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    const expenseCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as { type?: string; expenses?: { total: number }[] })
      .find(call => call.type === undefined);

    expect(expenseCall).toBeDefined();
    expect(expenseCall?.expenses?.[5]?.total).toBe(100);
  });

  it("adjusts income chart totals with split shares", () => {
    splits = [
      buildSplit({
        id: "split-income-chart",
        unifiedTransactionId: "income-chart-1",
        creditDebitType: "CREDITO",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: true,
      }),
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));

    const incomeCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as { type?: string; expenses?: { total: number }[] })
      .find(call => call.type === "income");

    expect(incomeCall).toBeDefined();
    expect(incomeCall?.expenses?.[5]?.total).toBe(170);
  });

  it("uses the provided monthStartDay to assign income split totals to the right month", () => {
    splits = [
      buildSplit({
        id: "split-income-month-start-day",
        unifiedTransactionId: "income-month-start-day-1",
        creditDebitType: "CREDITO",
        transactionDateTime: "2025-12-10T10:00:00Z",
        transactionDate: "2025-12-10",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: false,
      }),
    ];
    rawIncomeMonthlyTotals = [
      { month: "2025-07-01", total: 0, label: "Jul" },
      { month: "2025-08-01", total: 0, label: "Ago" },
      { month: "2025-09-01", total: 0, label: "Set" },
      { month: "2025-10-01", total: 0, label: "Out" },
      { month: "2025-11-01", total: 0, label: "Nov" },
      { month: "2025-12-01", total: 0, label: "Dez" },
    ];

    render(<FinancesView hooks={hooks} monthStartDay={15} />);

    fireEvent.click(screen.getByText("Receitas"));

    const incomeCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as { type?: string; expenses?: { total: number }[] })
      .filter(call => call.type === "income")
      .at(-1);

    expect(incomeCall).toBeDefined();
    expect(incomeCall?.expenses?.map(item => item.total)).toEqual([
      0, 0, 0, 0, 20, 0,
    ]);
  });

  it("shows split-only income categories", () => {
    splits = [
      buildSplit({
        id: "split-income-category",
        unifiedTransactionId: "income-category-1",
        creditDebitType: "CREDITO",
        category: "Salary",
        totalAmountCents: 9000,
        userShareAmountCents: 3000,
        paidByCurrentUser: false,
      }),
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));

    expect(screen.getByText("Salary")).toBeInTheDocument();
  });

  it("adjusts selected income category chart and footer totals", () => {
    splits = [
      buildSplit({
        id: "split-income-selected",
        unifiedTransactionId: "income-selected-1",
        creditDebitType: "CREDITO",
        category: "Salary",
        transactionDateTime: "2025-12-10T10:00:00Z",
        transactionDate: "2025-12-10",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: true,
      }),
    ];
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];
    incomeCategoryMonthlyData = [
      { date: "2025-07-01", total: 10, label: "Jul" },
      { date: "2025-08-01", total: 20, label: "Ago" },
      { date: "2025-09-01", total: 30, label: "Set" },
      { date: "2025-10-01", total: 40, label: "Out" },
      { date: "2025-11-01", total: 50, label: "Nov" },
      { date: "2025-12-01", total: 100, label: "Dez" },
    ];
    incomeCategoryAvg = 30;
    incomeCategoryMonthTotal = 100;

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));
    fireEvent.click(screen.getByText("Salary"));

    const incomeCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .filter(call => call.type === "income")
      .at(-1);

    expect(incomeCall).toEqual(
      expect.objectContaining({
        categoryMonthTotal: 70,
        categoryMonthlyAverage: 30,
      })
    );

    const incomeExpenses = incomeCall?.expenses as Array<{ total: number }>;
    expect(incomeExpenses.at(-1)?.total).toBe(70);
  });

  it("merges income split transactions without duplicating unified ids", () => {
    splits = [
      buildSplit({
        id: "split-income-1",
        unifiedTransactionId: "income-txn-1",
        creditDebitType: "CREDITO",
        category: "Salary",
        transactionName: "Salary share existing",
        transactionDateTime: "2025-12-10T10:00:00Z",
        transactionDate: "2025-12-10",
      }),
      buildSplit({
        id: "split-income-2",
        unifiedTransactionId: "income-txn-2",
        creditDebitType: "CREDITO",
        category: "Salary",
        transactionName: "Salary share new",
        transactionDateTime: "2025-12-11T10:00:00Z",
        transactionDate: "2025-12-11",
      }),
    ];
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];
    rawIncomeCategoryTransactions = [
      buildTransaction({
        id: "income-txn-1",
        transactionName: "Original income txn",
        creditDebitType: "CREDITO",
        category: "Salary",
      }),
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));
    fireEvent.click(screen.getByText("Salary"));

    const lastCall =
      categoryTransactionListSpy.mock.calls[
        categoryTransactionListSpy.mock.calls.length - 1
      ]?.[0];
    expect(lastCall).toBeDefined();

    const transactionIds = lastCall.transactions.map(
      (transaction: CategoryTransaction) => transaction.id
    );
    expect(transactionIds).toEqual(["income-txn-2", "income-txn-1"]);
    expect(new Set(transactionIds).size).toBe(2);
  });

  it("keeps paid-by-current-user income splits backed by the raw drilldown row", () => {
    splits = [
      buildSplit({
        id: "split-income-paid-by-me",
        unifiedTransactionId: "income-paid-by-me",
        creditDebitType: "CREDITO",
        category: "Salary",
        transactionName: "Salary split should not duplicate",
        transactionDateTime: "2025-12-10T10:00:00Z",
        transactionDate: "2025-12-10",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: true,
      }),
    ];
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];
    rawIncomeCategoryTransactions = [
      buildTransaction({
        id: "income-paid-by-me",
        transactionName: "Original salary income",
        creditDebitType: "CREDITO",
        category: "Salary",
      }),
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));
    fireEvent.click(screen.getByText("Salary"));

    const lastCall =
      categoryTransactionListSpy.mock.calls[
        categoryTransactionListSpy.mock.calls.length - 1
      ]?.[0];
    expect(lastCall).toBeDefined();

    const transactions = lastCall.transactions as CategoryTransaction[];
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toEqual(
      expect.objectContaining({
        id: "income-paid-by-me",
        transactionName: "Original salary income",
      })
    );
  });

  it("shows a split loading skeleton in Receitas while splits load", () => {
    splitsIsLoading = true;
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));

    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  });

  it("shows a split error state in Receitas when split loading fails", () => {
    splitsIsError = true;
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));

    expect(
      screen.getByText("Não foi possível carregar as receitas divididas agora.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  });

  it("shows a loading skeleton in Receitas while income unified data loads", () => {
    incomeIsLoading = true;
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));

    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  });

  it("shows an error state in Receitas when income unified data fails", () => {
    incomeIsError = true;
    rawSelectedIncomeCategories = [
      { name: "Salary", value: 100, percentage: 100 },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Receitas"));

    expect(
      screen.getByText("Não foi possível carregar as receitas divididas agora.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  });

  it("shows the manual transaction CTA only in unified views", () => {
    render(<FinancesView hooks={hooks} />);

    expect(
      screen.getByRole("button", { name: "Adicionar transação" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Contas"));
    expect(
      screen.queryByRole("button", { name: "Adicionar transação" })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Receitas"));
    expect(
      screen.getByRole("button", { name: "Adicionar transação" })
    ).toBeInTheDocument();
  });

  it("opens the manual transaction drawer from the header CTA", () => {
    render(<FinancesView hooks={hooks} />);

    expect(manualTransactionDrawerSpy).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar transação" })
    );

    expect(manualTransactionDrawerSpy.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ open: true })
    );
  });

  it("centers analysis tabs when the manual transaction CTA is hidden", () => {
    const { rerender } = render(
      <FinancesView
        hooks={hooks}
        variant="analysis"
        showManualTransactionCta={true}
      />
    );

    const tabsRootWithCta = screen.getByRole("tablist").parentElement;
    expect(tabsRootWithCta).toHaveClass("w-full", "sm:w-auto");
    expect(tabsRootWithCta?.parentElement).toHaveClass(
      "sm:flex-row",
      "sm:items-center",
      "sm:justify-between"
    );

    rerender(
      <FinancesView
        hooks={hooks}
        variant="analysis"
        showManualTransactionCta={false}
      />
    );

    const tabsRootWithoutCta = screen.getByRole("tablist").parentElement;
    expect(tabsRootWithoutCta).toHaveClass("w-full", "sm:w-auto");
    expect(tabsRootWithoutCta?.parentElement).toHaveClass(
      "items-center",
      "sm:flex-row",
      "sm:justify-center"
    );
  });

  it("initializes the Contas tab with all accounts selected", () => {
    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Contas"));

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-1", "account-2"],
        options: expect.objectContaining({
          enabled: true,
          limit: 20,
        }),
      })
    );
    expect(screen.getByText(/300,00/)).toBeInTheDocument();
  });

  it("isolates one account when clicked while all accounts are selected", () => {
    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Contas"));
    fireEvent.click(screen.getByRole("button", { name: /Banco 1/i }));

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-1"],
      })
    );
    expect(
      within(screen.getByText("Saldo total").parentElement!).getByText(/100,00/)
    ).toBeInTheDocument();
  });

  it("does not allow deselecting the last selected account", () => {
    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Contas"));
    fireEvent.click(screen.getByRole("button", { name: /Banco 1/i }));
    fireEvent.click(screen.getByRole("button", { name: /Banco 1/i }));

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-1"],
      })
    );
  });

  it("resets Contas selection when the admin scope changes", () => {
    const { rerender } = render(
      <FinancesView hooks={hooks} accountSelectionScopeKey="user-a" />
    );

    fireEvent.click(screen.getByText("Contas"));
    fireEvent.click(screen.getByRole("button", { name: /Banco 1/i }));

    accounts = [
      {
        id: "account-3",
        balance: { available: 50, automaticallyInvested: 0, total: 50 },
        organization: { logo: null },
        bankName: { shortName: "Banco 3", longName: "Banco 3" },
        branch: { code: "0003", number: "000789" },
      },
      {
        id: "account-4",
        balance: { available: 70, automaticallyInvested: 0, total: 70 },
        organization: { logo: null },
        bankName: { shortName: "Banco 4", longName: "Banco 4" },
        branch: { code: "0004", number: "000987" },
      },
    ];

    rerender(<FinancesView hooks={hooks} accountSelectionScopeKey="user-b" />);

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-3", "account-4"],
      })
    );
    expect(screen.getByText(/120,00/)).toBeInTheDocument();
  });

  it("preserves the Contas selection when accounts refetch with the same ids", () => {
    const { rerender } = render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Contas"));
    fireEvent.click(screen.getByRole("button", { name: /Banco 1/i }));

    accounts = [
      {
        id: "account-1",
        balance: { available: 100, automaticallyInvested: 0, total: 100 },
        organization: { logo: null },
        bankName: { shortName: "Banco 1", longName: "Banco 1" },
        branch: { code: "0001", number: "000123" },
      },
      {
        id: "account-2",
        balance: { available: 200, automaticallyInvested: 0, total: 200 },
        organization: { logo: null },
        bankName: { shortName: "Banco 2", longName: "Banco 2" },
        branch: { code: "0002", number: "000456" },
      },
    ];

    rerender(<FinancesView hooks={hooks} />);

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-1"],
      })
    );
    expect(
      within(screen.getByText("Saldo total").parentElement!).getByText(/100,00/)
    ).toBeInTheDocument();
  });

  it("resets Contas selection when the page is shown after a reload", () => {
    const originalGetEntriesByType = window.performance.getEntriesByType;

    Object.defineProperty(window.performance, "getEntriesByType", {
      configurable: true,
      value: (type: string) => {
        if (type === "navigation") {
          return [{ type: "reload" }] as unknown as PerformanceEntryList;
        }

        return [];
      },
    });

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Contas"));
    fireEvent.click(screen.getByRole("button", { name: /Banco 1/i }));

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-1"],
      })
    );

    act(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true })
      );
    });

    expect(useAccountTransactionsCalls.at(-1)).toEqual(
      expect.objectContaining({
        accountIds: ["account-1", "account-2"],
      })
    );
    expect(screen.getByText(/300,00/)).toBeInTheDocument();

    Object.defineProperty(window.performance, "getEntriesByType", {
      configurable: true,
      value: originalGetEntriesByType,
    });
  });

  it("passes result month selection props to MonthlyAnalysis", () => {
    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    const resultCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(call => call.type === "result");

    expect(resultCall).toEqual(
      expect.objectContaining({
        type: "result",
        selectedMonth: 5,
        onMonthSelect: expect.any(Function),
      })
    );
  });

  it("passes result chart data dates as ISO strings", () => {
    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    const resultCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(call => call.type === "result");

    const resultExpenses = resultCall?.expenses as Array<{ date: unknown }>;
    expect(typeof resultExpenses[0]?.date).toBe("string");
    expect(resultExpenses[0]?.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("shows a loading skeleton for resultado while splits are loading", () => {
    splitsIsLoading = true;

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    expect(monthlyAnalysisSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "result" }),
      expect.anything()
    );
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
  });

  it("shows an error state for resultado when split loading fails", () => {
    splitsIsError = true;

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    expect(
      screen.getByText("Não foi possível carregar o resultado dividido agora.")
    ).toBeInTheDocument();
    expect(monthlyAnalysisSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "result" }),
      expect.anything()
    );
  });

  it("derives result totals from the unified monthly income and expense series", () => {
    rawExpenseMonthlyTotals = [
      { month: "2025-07-01", total: 10, label: "Jul" },
      { month: "2025-08-01", total: 20, label: "Ago" },
      { month: "2025-09-01", total: 30, label: "Set" },
      { month: "2025-10-01", total: 40, label: "Out" },
      { month: "2025-11-01", total: 50, label: "Nov" },
      { month: "2025-12-01", total: 60, label: "Dez" },
    ];
    rawIncomeMonthlyTotals = [
      { month: "2025-07-01", total: 15, label: "Jul" },
      { month: "2025-08-01", total: 25, label: "Ago" },
      { month: "2025-09-01", total: 45, label: "Set" },
      { month: "2025-10-01", total: 45, label: "Out" },
      { month: "2025-11-01", total: 40, label: "Nov" },
      { month: "2025-12-01", total: 90, label: "Dez" },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    const resultCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(call => call.type === "result");

    expect(
      (resultCall?.expenses as Array<{ total: number }> | undefined)?.map(
        item => item.total
      )
    ).toEqual([5, 5, 15, 5, -10, 30]);
  });

  it("derives result totals by month key when unified series lengths differ", () => {
    rawExpenseMonthlyTotals = [
      { month: "2025-07-01", total: 10, label: "Jul" },
      { month: "2025-08-01", total: 20, label: "Ago" },
      { month: "2025-09-01", total: 30, label: "Set" },
      { month: "2025-10-01", total: 40, label: "Out" },
      { month: "2025-11-01", total: 50, label: "Nov" },
      { month: "2025-12-01", total: 60, label: "Dez" },
    ];
    rawIncomeMonthlyTotals = [
      { month: "2025-10-01", total: 100, label: "Out" },
      { month: "2025-11-01", total: 90, label: "Nov" },
      { month: "2025-12-01", total: 80, label: "Dez" },
    ];

    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    const resultCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(call => call.type === "result");

    expect(
      (resultCall?.expenses as Array<{ total: number }> | undefined)?.map(
        item => item.total
      )
    ).toEqual([-10, -20, -30, 60, 40, 20]);
  });

  it("wires result month selection to the result-specific setter", () => {
    render(<FinancesView hooks={hooks} />);

    fireEvent.click(screen.getByText("Resultado"));

    const resultCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(call => call.type === "result");

    expect(resultCall?.onMonthSelect).toEqual(expect.any(Function));

    (resultCall?.onMonthSelect as (monthIndex: number) => void)(2);

    expect(resultMonthSetter).toHaveBeenCalledWith(2);
    expect(expenseMonthSetter).not.toHaveBeenCalled();
    expect(incomeMonthSetter).not.toHaveBeenCalled();
  });

  it("keeps result month selection isolated from expense and income setters", () => {
    render(<FinancesView hooks={hooks} />);

    const expenseCall = monthlyAnalysisSpy.mock.calls.at(-1)?.[0] as
      | Record<string, unknown>
      | undefined;

    expect(expenseCall?.onMonthSelect).toEqual(expect.any(Function));
    (expenseCall?.onMonthSelect as (monthIndex: number) => void)(1);

    fireEvent.click(screen.getByText("Receitas"));

    const incomeCall = monthlyAnalysisSpy.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(call => call.type === "income");

    expect(incomeCall?.onMonthSelect).toEqual(expect.any(Function));
    (incomeCall?.onMonthSelect as (monthIndex: number) => void)(3);

    expect(expenseMonthSetter).toHaveBeenCalledWith(1);
    expect(incomeMonthSetter).toHaveBeenCalledWith(3);
    expect(resultMonthSetter).not.toHaveBeenCalled();
  });

  it("falls back to Gastos when analysis receives an unsupported initial view", () => {
    render(
      <FinancesView hooks={hooks} variant="analysis" initialView="contas" />
    );

    expect(screen.getByRole("tab", { name: "Gastos" })).toHaveAttribute(
      "data-state",
      "active"
    );
  });

  it("forces the Contas view for the accounts variant", () => {
    render(
      <FinancesView hooks={hooks} variant="accounts" initialView="resultado" />
    );

    expect(screen.getByText("Saldo total")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(useUnifiedTransactionsCalls).toEqual(
      expect.arrayContaining([
        { type: "expenses", options: { enabled: false } },
        { type: "income", options: { enabled: false } },
      ])
    );
    expect(
      useUnifiedTransactionsCalls.every(call => call.options?.enabled === false)
    ).toBe(true);
    expect(useUnifiedTransactionsForMonthCalls).toEqual(
      expect.arrayContaining([
        { type: "expenses", monthIndex: 5, options: { enabled: false } },
        { type: "income", monthIndex: 5, options: { enabled: false } },
      ])
    );
    expect(
      useUnifiedTransactionsForMonthCalls.every(
        call => call.options?.enabled === false
      )
    ).toBe(true);
    expect(useCategoryTransactionsCalls).toEqual(
      expect.arrayContaining([
        {
          type: "expenses",
          monthIndex: 5,
          categoryName: null,
          options: { enabled: false },
        },
        {
          type: "income",
          monthIndex: 5,
          categoryName: null,
          options: { enabled: false },
        },
      ])
    );
    expect(
      useCategoryTransactionsCalls.every(
        call => call.options?.enabled === false
      )
    ).toBe(true);
    expect(useUserSplitsCalls).toEqual(
      expect.arrayContaining([
        { months: undefined, options: { enabled: false } },
      ])
    );
    expect(
      useUserSplitsCalls.every(call => call.options?.enabled === false)
    ).toBe(true);
  });

  it("forces the Cartões view for the credit-cards variant", () => {
    render(
      <FinancesView
        hooks={hooks}
        variant="credit-cards"
        initialView="resultado"
      />
    );

    expect(screen.getByTestId("credit-cards-overview")).toBeInTheDocument();
    expect(useUnifiedTransactionsCalls).toEqual(
      expect.arrayContaining([
        { type: "expenses", options: { enabled: false } },
        { type: "income", options: { enabled: false } },
      ])
    );
    expect(
      useUnifiedTransactionsCalls.every(call => call.options?.enabled === false)
    ).toBe(true);
    expect(useUserSplitsCalls).toEqual(
      expect.arrayContaining([
        { months: undefined, options: { enabled: false } },
      ])
    );
    expect(
      useUserSplitsCalls.every(call => call.options?.enabled === false)
    ).toBe(true);
  });
});
