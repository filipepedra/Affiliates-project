import { cn, formatCurrency } from "@/lib/utils";
import { format, parseISO, startOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bar, BarChart, XAxis, Cell } from "recharts";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import { useEffect, useState } from "react";

interface MonthlyAnalysisProps {
  expenses: {
    date: Date | string;
    total: number | { amount: number };
    label?: string; // Label do mês vindo do backend
  }[];
  overlayExpenses?: {
    date: Date | string;
    total: number | { amount: number };
    label?: string;
  }[];
  months?: number;
  type?: "expenses" | "income" | "result";
  selectedMonth?: number;
  onMonthSelect?: (
    monthIndex: number,
    monthData: { month: string; total: number }
  ) => void;
  footerClassName?: string;
  categoryMonthlyAverage?: number;
  categoryMonthTotal?: number;
  selectedCategoryColor?: string;
}

type OverlayBarShapeProps = {
  fill?: string;
  height?: number;
  payload?: { isSelected?: boolean; overlayTotal?: number; total?: number };
  value?: number;
  width?: number;
  x?: number;
  y?: number;
};

export function getMonthlyAnalysisBaseFill(params: {
  hasOverlay: boolean;
  isSelected: boolean;
  selectedCategoryColor?: string;
}) {
  const { hasOverlay, isSelected, selectedCategoryColor } = params;

  if (hasOverlay) {
    return isSelected
      ? "hsl(var(--primary-light))"
      : "hsl(var(--secondary) / 0.65)";
  }

  return isSelected
    ? selectedCategoryColor || "hsl(var(--primary))"
    : "hsl(var(--secondary))";
}

export function getMonthlyAnalysisOverlayFill(isSelected: boolean) {
  return isSelected
    ? "hsl(var(--primary))"
    : "hsl(var(--muted-foreground) / 0.06)";
}

export function normalizeMonthlyAnalysisTotal(
  total: number,
  type: "expenses" | "income" | "result"
) {
  return type === "income" ? Math.abs(total) : total;
}

function getLastXMonthsExpenses(
  expenses: MonthlyAnalysisProps["expenses"],
  months: number
) {
  // O backend já retorna os dados agrupados pelos períodos customizados com o label correto
  const relevantExpenses = months > 0 ? expenses.slice(-months) : expenses;

  return relevantExpenses.map(expense => {
    const total =
      typeof expense.total === "number"
        ? expense.total
        : expense.total.amount || 0;

    // Usar o label do backend se disponível, caso contrário calcular
    let monthLabel: string;
    if (expense.label) {
      monthLabel = expense.label;
    } else {
      const expenseDate =
        typeof expense.date === "string"
          ? parseISO(expense.date)
          : expense.date;
      monthLabel = format(startOfMonth(expenseDate), "MMMM", { locale: ptBR });
    }

    return {
      month: monthLabel,
      total,
    };
  });
}

const getChartConfig = (type: "expenses" | "income" | "result" = "expenses") =>
  ({
    total: {
      label:
        type === "income"
          ? "Receitas"
          : type === "result"
            ? "Resultado"
            : "Gastos",
      color: "var(--primary)",
    },
  }) satisfies ChartConfig;

function OverlayBarShape({
  fill,
  height = 0,
  payload,
  value = 0,
  width = 0,
  x = 0,
  y = 0,
}: OverlayBarShapeProps) {
  const overlayWidth = width;
  const overlayX = x;
  const overlayValue = payload?.overlayTotal || 0;
  const totalValue = typeof value === "number" ? value : payload?.total || 0;
  const overlayRatio =
    totalValue > 0 ? Math.min(overlayValue / totalValue, 1) : 0;
  const overlayHeight = height * overlayRatio;
  const overlayY = y + (height - overlayHeight);
  const overlayFill = getMonthlyAnalysisOverlayFill(
    payload?.isSelected ?? false
  );
  const overlayBottomRadius = Math.min(8, overlayWidth / 2, overlayHeight / 2);
  const overlayPath =
    overlayHeight > 0
      ? [
          `M${overlayX} ${overlayY}`,
          `H${overlayX + overlayWidth}`,
          `V${overlayY + overlayHeight - overlayBottomRadius}`,
          `Q${overlayX + overlayWidth} ${overlayY + overlayHeight} ${overlayX + overlayWidth - overlayBottomRadius} ${overlayY + overlayHeight}`,
          `H${overlayX + overlayBottomRadius}`,
          `Q${overlayX} ${overlayY + overlayHeight} ${overlayX} ${overlayY + overlayHeight - overlayBottomRadius}`,
          "Z",
        ].join(" ")
      : "";

  return (
    <>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={8}
        ry={8}
        fill={fill}
      />
      {overlayHeight > 0 ? <path d={overlayPath} fill={overlayFill} /> : null}
    </>
  );
}

export function MonthlyAnalysis({
  expenses,
  overlayExpenses,
  months = 6,
  type = "expenses",
  selectedMonth = 5, // Default: mês atual (último mês)
  onMonthSelect,
  footerClassName,
  categoryMonthlyAverage,
  categoryMonthTotal,
  selectedCategoryColor,
}: MonthlyAnalysisProps) {
  const [isLargeScreen, setIsLargeScreen] = useState(false);
  const isIncome = type === "income";
  const isResult = type === "result";

  useEffect(() => {
    const checkScreenSize = () => {
      setIsLargeScreen(window.innerWidth >= 1024); // lg breakpoint
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);

    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  const data = getLastXMonthsExpenses(expenses, months).map(month => ({
    ...month,
    total: normalizeMonthlyAnalysisTotal(month.total, type),
  }));
  const overlayData = overlayExpenses
    ? getLastXMonthsExpenses(overlayExpenses, months).map(month => ({
        ...month,
        total: normalizeMonthlyAnalysisTotal(month.total, type),
      }))
    : [];
  const chartData = data.map((month, index) => ({
    ...month,
    isSelected: index === selectedMonth,
    overlayTotal: overlayData[index]?.total || 0,
  }));

  // Calculate average of the first 5 months (excluding current month)
  const averageExpense =
    data.length > 1
      ? data.slice(0, -1).reduce((sum, month) => sum + month.total, 0) /
        (data.length - 1)
      : 0;

  const chartConfig = getChartConfig(type);

  // Handle bar click
  const handleBarClick = (
    data: { month: string; total: number },
    index: number
  ) => {
    if (onMonthSelect && data) {
      onMonthSelect(index, data);
    }
  };

  // Get selected month total and name
  const selectedMonthTotal = data[selectedMonth]?.total || 0;
  const selectedMonthName = data[selectedMonth]?.month || "";

  // Use category values if provided
  const normalizedCategoryMonthlyAverage =
    categoryMonthlyAverage !== undefined
      ? normalizeMonthlyAnalysisTotal(categoryMonthlyAverage, type)
      : undefined;
  const normalizedCategoryMonthTotal =
    categoryMonthTotal !== undefined
      ? normalizeMonthlyAnalysisTotal(categoryMonthTotal, type)
      : undefined;

  const displayAverage =
    normalizedCategoryMonthlyAverage !== undefined
      ? normalizedCategoryMonthlyAverage
      : averageExpense;
  const displayMonthTotal =
    normalizedCategoryMonthTotal !== undefined
      ? normalizedCategoryMonthTotal
      : selectedMonthTotal;

  return (
    <Card className="border-0 bg-transparent shadow-none">
      <CardContent className="px-0">
        <ChartContainer config={chartConfig}>
          <BarChart accessibilityLayer data={chartData}>
            <XAxis
              dataKey="month"
              tickLine={false}
              tickMargin={10}
              axisLine={false}
              tickFormatter={value => value.slice(0, 3)}
            />
            {isLargeScreen && (
              <ChartTooltip
                cursor={false}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;

                  const totalData = payload.find(
                    item => item.dataKey === "total"
                  );
                  const overlayValue =
                    typeof totalData?.payload?.overlayTotal === "number"
                      ? totalData.payload.overlayTotal
                      : 0;
                  return (
                    <div className="rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
                      <div className="flex flex-col gap-1">
                        {overlayExpenses ? (
                          <div className="flex items-center gap-1">
                            <span className="text-muted-foreground mr-1">
                              Sua parte
                            </span>
                            <span className="font-mono font-medium tabular-nums text-foreground">
                              R${" "}
                              {overlayValue.toLocaleString("pt-BR", {
                                minimumFractionDigits: 2,
                                useGrouping: true,
                              })}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex items-center gap-1">
                          <span className="text-muted-foreground mr-1">
                            {isIncome
                              ? "Receitas"
                              : isResult
                                ? "Resultado"
                                : "Gastos"}
                          </span>
                          <span className="font-mono font-medium tabular-nums text-foreground">
                            R${" "}
                            {totalData?.value?.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                              useGrouping: true,
                            })}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
            )}
            <Bar
              dataKey="total"
              radius={8}
              shape={overlayExpenses ? <OverlayBarShape /> : undefined}
            >
              {chartData.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={getMonthlyAnalysisBaseFill({
                    hasOverlay: Boolean(overlayExpenses),
                    isSelected: index === selectedMonth,
                    selectedCategoryColor,
                  })}
                  onClick={() => handleBarClick(entry, index)}
                  style={{ cursor: onMonthSelect ? "pointer" : "default" }}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter
        className={cn(
          "flex justify-between items-start gap-2 px-0 pb-8 text-sm",
          footerClassName
        )}
      >
        <div className="flex-col items-start gap-2">
          <div className="leading-none font-semibold text-base mb-1">
            {formatCurrency(displayAverage)}
          </div>
          <div className="text-muted-foreground leading-none">
            {isIncome
              ? "Receita média mensal"
              : isResult
                ? "Resultado médio mensal"
                : "Gasto médio mensal"}
          </div>
        </div>
        <div className="flex-col items-end gap-2">
          <div className="leading-none font-semibold text-base text-right mb-1">
            {formatCurrency(displayMonthTotal)}
          </div>
          <div className="text-muted-foreground leading-none text-right">
            {isIncome
              ? `Receitas ${selectedMonthName.slice(0, 3)}`
              : isResult
                ? `Resultado ${selectedMonthName.slice(0, 3)}`
                : `Gastos ${selectedMonthName.slice(0, 3)}`}
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}
