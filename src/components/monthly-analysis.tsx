import { formatCurrency } from "@/lib/utils";
import {
  format,
  isSameMonth,
  subMonths,
  parseISO,
  startOfMonth,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bar, BarChart, XAxis, Cell } from "recharts";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import { useEffect, useState } from "react";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

interface MonthlyAnalysisProps {
  expenses: { date: Date | string; total: number | { amount: number } }[];
  months?: number;
  type?: "expenses" | "gains" | "result";
  selectedMonth?: number;
  onMonthSelect?: (
    monthIndex: number,
    monthData: { month: string; total: number }
  ) => void;
  categoryMonthlyAverage?: number;
  categoryMonthTotal?: number;
  selectedCategoryColor?: string;
  monthStartDay?: number;
}

function getLastXMonthsExpenses(
  expenses: MonthlyAnalysisProps["expenses"],
  months: number,
  monthStartDay?: number
) {
  // Use custom month periods if monthStartDay is provided
  if (monthStartDay && monthStartDay !== 1) {
    const periods = getCustomMonthPeriods(months, monthStartDay);
    const result = periods.map(period => ({
      month: period.label,
      total: 0,
      periodStart: period.start,
      periodEnd: period.end,
    }));

    expenses.forEach(expense => {
      const expenseDate =
        typeof expense.date === "string" ? parseISO(expense.date) : expense.date;
      
      const periodIndex = result.findIndex(period => {
        return (
          expenseDate >= period.periodStart && expenseDate <= period.periodEnd
        );
      });

      if (periodIndex !== -1) {
        const total =
          typeof expense.total === "number"
            ? expense.total
            : expense.total.amount || 0;
        result[periodIndex].total += total;
      }
    });

    return result.map(({ month, total }) => ({ month, total }));
  }

  // Default behavior: calendar months
  const today = new Date();
  const lastXMonths = Array.from({ length: months }, (_, i) => {
    const date = subMonths(today, i);
    return {
      month: format(startOfMonth(date), "MMMM", { locale: ptBR }),
      total: 0,
    };
  });

  expenses.forEach(expense => {
    const expenseDate =
      typeof expense.date === "string" ? parseISO(expense.date) : expense.date;
    const index = lastXMonths.findIndex(monthData => {
      const monthDate = subMonths(today, lastXMonths.indexOf(monthData));
      return isSameMonth(expenseDate, monthDate);
    });
    if (index !== -1) {
      const total =
        typeof expense.total === "number"
          ? expense.total
          : expense.total.amount || 0;
      lastXMonths[index].total += total;
    }
  });

  return lastXMonths.reverse();
}

const getChartConfig = (type: "expenses" | "gains" | "result" = "expenses") =>
  ({
    total: {
      label:
        type === "gains"
          ? "Entradas"
          : type === "result"
            ? "Resultado"
            : "Gastos",
      color: "var(--primary)",
    },
  }) satisfies ChartConfig;

export function MonthlyAnalysis({
  expenses,
  months = 6,
  type = "expenses",
  selectedMonth = 5, // Default: mês atual (último mês)
  onMonthSelect,
  categoryMonthlyAverage,
  categoryMonthTotal,
  selectedCategoryColor,
  monthStartDay,
}: MonthlyAnalysisProps) {
  const [isLargeScreen, setIsLargeScreen] = useState(false);

  useEffect(() => {
    const checkScreenSize = () => {
      setIsLargeScreen(window.innerWidth >= 1024); // lg breakpoint
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);

    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  const data = getLastXMonthsExpenses(expenses, months, monthStartDay);
  console.log("MonthlyAnalysis", { data, expenses });

  // Calculate average of the first 5 months (excluding current month)
  const averageExpense =
    data.length > 1
      ? data.slice(0, -1).reduce((sum, month) => sum + month.total, 0) /
        (data.length - 1)
      : 0;

  const chartConfig = getChartConfig(type);
  const isGains = type === "gains";
  const isResult = type === "result";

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
  const displayAverage =
    categoryMonthlyAverage !== undefined
      ? categoryMonthlyAverage
      : averageExpense;
  const displayMonthTotal =
    categoryMonthTotal !== undefined ? categoryMonthTotal : selectedMonthTotal;

  return (
    <Card className="border-0 shadow-none">
      <CardContent className="px-0">
        <ChartContainer config={chartConfig}>
          <BarChart accessibilityLayer data={data}>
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

                  const data = payload[0];
                  return (
                    <div className="rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
                      <div className="flex items-center gap-1">
                        <span className="text-muted-foreground mr-1">
                          {isGains
                            ? "Entradas"
                            : isResult
                              ? "Resultado"
                              : "Gastos"}
                        </span>
                        <span className="font-mono font-medium tabular-nums text-foreground">
                          R${" "}
                          {data.value?.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                            useGrouping: true,
                          })}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
            )}
            <Bar dataKey="total" radius={8} onClick={handleBarClick}>
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={
                    index === selectedMonth
                      ? selectedCategoryColor || "hsl(var(--primary))"
                      : "hsl(var(--secondary))"
                  }
                  style={{ cursor: onMonthSelect ? "pointer" : "default" }}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="flex justify-between items-start gap-2 text-sm px-0 pb-8">
        <div className="flex-col items-start gap-2">
          <div className="leading-none font-semibold text-base mb-1">
            {formatCurrency(displayAverage)}
          </div>
          <div className="text-muted-foreground leading-none">
            {isGains
              ? "Entrada média mensal"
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
            {isGains
              ? `Entradas ${selectedMonthName.slice(0, 3)}`
              : isResult
                ? `Resultado ${selectedMonthName.slice(0, 3)}`
                : `Gastos ${selectedMonthName.slice(0, 3)}`}
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}
