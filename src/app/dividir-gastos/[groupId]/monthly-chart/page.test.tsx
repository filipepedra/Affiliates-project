import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import GroupMonthlyChartPage from "./page";
import type { TransactionSplitsSummaryData } from "@/lib/api";

const pushMock = jest.fn();
const refetchSummaryMock = jest.fn();
const refetchGroupMock = jest.fn();
const monthlyAnalysisSpy = jest.fn();

let mockSummaryState: {
  summary: TransactionSplitsSummaryData | null;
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

jest.mock("@/components/ui/tabs", () => ({
  Tabs: ({
    children,
    onValueChange,
  }: {
    children: React.ReactNode;
    onValueChange?: (value: string) => void;
  }) => (
    <div>
      {children}
      <button type="button" onClick={() => onValueChange?.("expenses")}>
        Tab gastos
      </button>
      <button type="button" onClick={() => onValueChange?.("gains")}>
        Tab receitas
      </button>
      <button type="button" onClick={() => onValueChange?.("result")}>
        Tab saldo
      </button>
    </div>
  ),
  TabsList: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TabsTrigger: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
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
    type,
    selectedMonth,
    onMonthSelect,
  }: {
    expenses: Array<{ label: string; total: number }>;
    overlayExpenses?: Array<{ label: string; total: number }>;
    type?: "expenses" | "gains" | "result";
    selectedMonth: number;
    onMonthSelect?: (
      monthIndex: number,
      monthData: { month: string; total: number }
    ) => void;
  }) => {
    monthlyAnalysisSpy({ expenses, overlayExpenses, selectedMonth, type });

    return (
      <div>
        <div>Monthly chart</div>
        <div>{`View ${type || "expenses"}`}</div>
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
        type: "expenses",
        overlayExpenses: expect.arrayContaining([
          expect.objectContaining({ label: "fev", total: 279.86 }),
        ]),
      })
    );

    fireEvent.click(screen.getByText("Selecionar nov"));

    expect(screen.getByText("R$ 180,00")).toBeInTheDocument();
    expect(screen.getByText("38% do total")).toBeInTheDocument();
  });

  it("switches to receitas view with positive values and keeps user-share card", () => {
    mockSummaryState.summary = {
      monthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 480 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: -320 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 620 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 180 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: -160 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 279.86 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
    };

    render(<GroupMonthlyChartPage />);

    fireEvent.click(screen.getByText("Tab receitas"));

    expect(screen.getByText("Sua parte")).toBeInTheDocument();
    expect(monthlyAnalysisSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "gains",
        expenses: expect.arrayContaining([
          expect.objectContaining({ label: "jan", total: 320 }),
        ]),
        overlayExpenses: expect.arrayContaining([
          expect.objectContaining({ label: "jan", total: 160 }),
        ]),
      })
    );
  });

  it("switches to saldo view, hides user-share card and computes gains minus expenses", () => {
    mockSummaryState.summary = {
      monthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 480 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: -320 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 620 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 180 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: -160 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 279.86 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      monthlyExpenseTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 100 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 620 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      monthlyGainTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 420 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyExpenseTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 80 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 279.86 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyGainTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 240 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
    };

    render(<GroupMonthlyChartPage />);

    fireEvent.click(screen.getByText("Tab saldo"));

    expect(screen.queryByText("Sua parte")).not.toBeInTheDocument();
    expect(monthlyAnalysisSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "result",
        overlayExpenses: undefined,
        expenses: expect.arrayContaining([
          expect.objectContaining({ label: "jan", total: 320 }),
          expect.objectContaining({ label: "fev", total: -620 }),
        ]),
      })
    );
  });

  it("keeps month positive in saldo when gains are greater than expenses", () => {
    mockSummaryState.summary = {
      monthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 1100 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 550 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      monthlyExpenseTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 350 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      monthlyGainTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 950 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyExpenseTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 175 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyGainTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 475 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 0 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
    };

    render(<GroupMonthlyChartPage />);

    fireEvent.click(screen.getByText("Tab saldo"));

    expect(monthlyAnalysisSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "result",
        expenses: expect.arrayContaining([
          expect.objectContaining({ label: "jan", total: 600 }),
        ]),
      })
    );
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
      screen.getByText("Nenhum gasto dividido ainda")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Adicione gastos em Viagem para acompanhar a evolução mensal."
      )
    ).toBeInTheDocument();
  });

  it("navigates back to the group expenses route", () => {
    render(<GroupMonthlyChartPage />);

    fireEvent.click(screen.getByLabelText("Voltar"));

    expect(pushMock).toHaveBeenCalledWith("/dividir-gastos/group-1/gastos");
  });

  it("shows ganhos empty state copy when only expenses exist", () => {
    render(<GroupMonthlyChartPage />);

    fireEvent.click(screen.getByText("Tab receitas"));

    expect(
      screen.getByText("Nenhuma receita dividida ainda")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Adicione receitas em Viagem para acompanhar a evolução mensal."
      )
    ).toBeInTheDocument();
  });

  it("uses separated expense totals when summary includes mixed net values", () => {
    mockSummaryState.summary = {
      monthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 750 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 428.21 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      monthlyExpenseTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 1000 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      monthlyGainTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 250 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyExpenseTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 500 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
      userShareMonthlyGainTotals: [
        { month: "2025-10-01T00:00:00.000Z", label: "out", total: 0 },
        { month: "2025-11-01T00:00:00.000Z", label: "nov", total: 0 },
        { month: "2025-12-01T00:00:00.000Z", label: "dez", total: 0 },
        { month: "2026-01-01T00:00:00.000Z", label: "jan", total: 0 },
        { month: "2026-02-01T00:00:00.000Z", label: "fev", total: 71.79 },
        { month: "2026-03-01T00:00:00.000Z", label: "mar", total: 0 },
      ],
    };

    render(<GroupMonthlyChartPage />);

    expect(monthlyAnalysisSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "expenses",
        expenses: expect.arrayContaining([
          expect.objectContaining({ label: "fev", total: 1000 }),
        ]),
      })
    );
  });
});
