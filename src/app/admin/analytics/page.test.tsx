import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import AdminAnalyticsPage from "./page";
import { buildCategoryAnalytics } from "@/lib/analytics/category-analytics";
import { useAdminIncomeBreakdown } from "@/hooks/use-admin-income-breakdown";
import { useAdminInvestments } from "@/hooks/use-admin-investments";
import { useAdminUnifiedTransactions } from "@/hooks/use-admin-unified-transactions";
import { useAdminUserSelection } from "@/hooks/use-admin-user-selection";

jest.mock("@/hooks/use-admin-user-selection", () => ({
  useAdminUserSelection: jest.fn(),
}));

jest.mock("@/hooks/use-admin-unified-transactions", () => ({
  useAdminUnifiedTransactions: jest.fn(),
}));

jest.mock("@/hooks/use-admin-investments", () => ({
  useAdminInvestments: jest.fn(),
}));

jest.mock("@/hooks/use-admin-income-breakdown", () => ({
  useAdminIncomeBreakdown: jest.fn(),
}));

jest.mock("@/lib/analytics/category-analytics", () => ({
  buildCategoryAnalytics: jest.fn(),
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/admin/analytics/summary-card", () => ({
  SummaryCard: ({ label }: { label: string }) => <div>{label}</div>,
}));

jest.mock(
  "@/components/admin/analytics/category-monthly-distribution-table",
  () => ({
    CategoryMonthlyDistributionTable: () => <div>Distribuição mensal</div>,
  })
);

jest.mock("@/components/admin/analytics/category-monthly-table", () => ({
  CategoryMonthlyTable: () => <div>Tabela mensal</div>,
}));

jest.mock("@/components/admin/analytics/variation-table", () => ({
  VariationTable: ({ title }: { title: string }) => <div>{title}</div>,
}));

jest.mock("@/components/admin/analytics/investments-table", () => ({
  InvestmentsTable: () => <div>Investimentos</div>,
}));

jest.mock("@/components/admin/analytics/income-transactions-section", () => ({
  IncomeTransactionsSection: () => <div>Receitas</div>,
}));

jest.mock("@/components/admin/analytics/analytics-skeleton", () => ({
  AnalyticsSkeleton: () => <div>Loading analytics</div>,
}));

jest.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <div>{placeholder}</div>
  ),
  SelectContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
    <div data-value={value}>{children}</div>
  ),
}));

jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardDescription: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  CardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div>Loading selector</div>,
}));

const mockUseAdminUserSelection = useAdminUserSelection as jest.Mock;
const mockUseAdminUnifiedTransactions =
  useAdminUnifiedTransactions as jest.Mock;
const mockUseAdminInvestments = useAdminInvestments as jest.Mock;
const mockUseAdminIncomeBreakdown = useAdminIncomeBreakdown as jest.Mock;
const mockBuildCategoryAnalytics = buildCategoryAnalytics as jest.Mock;

const selectedUser = {
  id: "user-1",
  email: "admin@example.com",
  name: "Admin",
  monthStartDay: 10,
};

const expenseSummary = {
  monthlyTotals: [{ month: "2026-03", label: "Mar/2026", total: 1200 }],
  categoriesByMonth: [
    {
      month: "2026-03",
      label: "Mar/2026",
      categories: [{ name: "Moradia", value: 1200 }],
    },
  ],
  overallCategories: [],
  totalTransactions: 1,
};

describe("AdminAnalyticsPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockUseAdminUnifiedTransactions.mockReturnValue({
      data: expenseSummary,
      isLoading: false,
      isFetching: false,
    });
    mockUseAdminInvestments.mockReturnValue({
      data: [
        {
          month: "2026-03",
          label: "Mar/2026",
          invested: 20,
          rescued: 0,
          net: 20,
        },
      ],
      isLoading: false,
    });
    mockUseAdminIncomeBreakdown.mockReturnValue({
      data: {
        period: {
          start: "2026-03-01",
          end: "2026-03-31",
          label: "Mar/2026",
        },
        regularTransactions: [],
        salaryTransactions: [],
      },
      isLoading: false,
      error: null,
    });
    mockBuildCategoryAnalytics.mockReturnValue([
      {
        name: "Moradia",
        total: 1200,
        historicalAverage: 800,
        currentMonthValue: 1200,
        absoluteChange: 400,
        percentageChange: 50,
      },
    ]);
  });

  it("suppresses analytics fallback content while URL hydration is pending and renders the selected-user view afterward", () => {
    mockUseAdminUserSelection.mockReturnValue({
      users: [],
      selectedUserId: "user-1",
      selectedUser: undefined,
      setSelectedUserId: jest.fn(),
      isInitialLoading: false,
      isHydratingSelectedUser: true,
      initialLoadError: null,
      invalidUrlUserMessage: undefined,
      isSelectionReady: false,
    });

    const { rerender } = render(<AdminAnalyticsPage />);

    expect(
      screen.queryByText(
        "Escolha um usuário para visualizar as análises automáticas."
      )
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Despesas - último mês")).not.toBeInTheDocument();

    mockUseAdminUserSelection.mockReturnValue({
      users: [selectedUser],
      selectedUserId: "user-1",
      selectedUser,
      setSelectedUserId: jest.fn(),
      isInitialLoading: false,
      isHydratingSelectedUser: false,
      initialLoadError: null,
      invalidUrlUserMessage: undefined,
      isSelectionReady: true,
    });

    rerender(<AdminAnalyticsPage />);

    expect(screen.getByText("Despesas - último mês")).toBeInTheDocument();
    expect(screen.getByText("Distribuição mensal")).toBeInTheDocument();
  });
});
