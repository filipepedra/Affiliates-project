import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import GroupMonthlyChartPage, { getSelectedShareMetrics } from "./page";

const pushMock = jest.fn();
const refetchSummaryMock = jest.fn();
const refetchGroupMock = jest.fn();
const monthlyAnalysisSpy = jest.fn();

let mockSummaryState: {
  summary: {
    monthlyTotals: Array<{ month: string; label: string; total: number }>;
    userShareMonthlyTotals: Array<{
      month: string;
      label: string;
      total: number;
    }>;
  } | null;
  isLoading: boolean;
  error: Error | null;
} = {
  summary: null,
  isLoading: false,
  error: null,
};

let mockGroupState: {
  group: { id: string; name: string } | undefined;
  isLoading: boolean;
  error: Error | null;
} = {
  group: { id: "group-1", name: "Viagem" },
  isLoading: false,
  error: null,
};

jest.mock("next/navigation", () => ({
  useParams: () => ({ groupId: "group-1" }),
  useRouter: () => ({ push: pushMock }),
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/hooks/use-transaction-splits-summary", () => ({
  useTransactionSplitsSummary: () => ({
    summary: mockSummaryState.summary,
    isLoading: mockSummaryState.isLoading,
    error: mockSummaryState.error,
    refetch: refetchSummaryMock,
  }),
}));

jest.mock("@/hooks/use-group", () => ({
  useGroup: () => ({
    group: mockGroupState.group,
    isLoading: mockGroupState.isLoading,
    error: mockGroupState.error,
    refetch: refetchGroupMock,
  }),
}));

jest.mock("@/components/monthly-analysis", () => ({
  MonthlyAnalysis: ({
    expenses,
    overlayExpenses,
    selectedMonth,
    onMonthSelect,
  }: {
    expenses: Array<{ label: string; total: number }>;
    overlayExpenses?: Array<{ label: string; total: number }>;
    selectedMonth: number;
    onMonthSelect?: (
      monthIndex: number,
      monthData: { month: string; total: number }
    ) => void;
  }) => {
    monthlyAnalysisSpy({ expenses, overlayExpenses, selectedMonth });

    return (
      <div>
        <div>Monthly chart</div>
        <div>{`Selected month ${selectedMonth}`}</div>
        <div>{expenses.map(item => item.label).join(",")}</div>
        <button
          type="button"
          onClick={() => onMonthSelect?.(1, { month: "nov", total: 480 })}
        >
          Selecionar nov
        </button>
      </div>
    );
  },
}));

describe("GroupMonthlyChartPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
    refetchSummaryMock.mockClear();
    refetchGroupMock.mockClear();
    monthlyAnalysisSpy.mockClear();
    mockSummaryState = {
      summary: {
        monthlyTotals: [
          { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
          { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 480 },
          { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
          { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
          { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 620 },
          { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
        ],
        userShareMonthlyTotals: [
          { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
          { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 180 },
          { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
          { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
          { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 279.86 },
          { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
        ],
      },
      isLoading: false,
      error: null,
    };
    mockGroupState = {
      group: { id: "group-1", name: "Viagem" },
      isLoading: false,
      error: null,
    };
  });

  it("renders the chart route and updates the user share when month selection changes", () => {
    render(<GroupMonthlyChartPage />);

    expect(screen.getByText("Gráfico mensal")).toBeInTheDocument();
    expect(screen.getByText("Monthly chart")).toBeInTheDocument();
    expect(screen.getByText("Sua parte")).toBeInTheDocument();
    expect(screen.getByText("R$ 279,86")).toBeInTheDocument();
    expect(screen.getByText("45% do total")).toBeInTheDocument();
    expect(monthlyAnalysisSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        overlayExpenses: expect.arrayContaining([
          expect.objectContaining({ label: "fev", total: 279.86 }),
        ]),
      })
    );

    fireEvent.click(screen.getByText("Selecionar nov"));

    expect(screen.getByText("R$ 180,00")).toBeInTheDocument();
    expect(screen.getByText("38% do total")).toBeInTheDocument();
  });

  it("calculates the selected share dynamically by month key", () => {
    expect(
      getSelectedShareMetrics({
        chartData: [
          { date: "2025-11-01T00:00:00.000Z", total: 480 },
          { date: "2026-02-01T00:00:00.000Z", total: 620 },
        ],
        selectedMonth: 0,
        summary: {
          monthlyTotals: [
            { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 480 },
            { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 620 },
          ],
          userShareMonthlyTotals: [
            { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 279.86 },
            { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 180 },
          ],
        },
      })
    ).toEqual({
      selectedTotal: 480,
      selectedUserShare: 180,
      selectedSharePercent: 38,
    });
  });

  it("shows an empty state when there is no split history", () => {
    mockSummaryState.summary = {
      monthlyTotals: Array.from({ length: 6 }, (_, index) => ({
        month: `2026-0${index + 1}-01T00:00:00.000Z`,
        label: `m${index + 1}`,
        total: 0,
      })),
      userShareMonthlyTotals: Array.from({ length: 6 }, (_, index) => ({
        month: `2026-0${index + 1}-01T00:00:00.000Z`,
        label: `m${index + 1}`,
        total: 0,
      })),
    };

    render(<GroupMonthlyChartPage />);

    expect(
      screen.getByText("Nenhuma movimentação dividida ainda")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Adicione movimentações em Viagem para acompanhar a evolução mensal."
      )
    ).toBeInTheDocument();
  });

  it("navigates back to the group expenses route", () => {
    render(<GroupMonthlyChartPage />);

    fireEvent.click(screen.getByLabelText("Voltar"));

    expect(pushMock).toHaveBeenCalledWith("/dividir-gastos/group-1/gastos");
  });
});
