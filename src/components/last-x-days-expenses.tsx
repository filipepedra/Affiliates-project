import { formatCurrency } from "@/lib/utils";
import { format, isSameDay, subDays, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface LastXDaysExpensesProps {
  expenses: { date: Date | string; total: number }[];
  days?: number;
}

function getLastXDaysExpenses(
  expenses: LastXDaysExpensesProps["expenses"],
  days: number,
) {
  const today = new Date();
  const lastXDays = Array.from({ length: days }, (_, i) => {
    const date = subDays(today, i);
    return {
      date: format(date, "yyyy-MM-dd", {
        locale: ptBR,
      }),
      total: 0,
    };
  });

  expenses.forEach((expense) => {
    const expenseDate =
      typeof expense.date === "string" ? parseISO(expense.date) : expense.date;
    const index = lastXDays.findIndex((day) =>
      isSameDay(expenseDate, parseISO(day.date)),
    );
    if (index !== -1) {
      lastXDays[index].total += expense.total;
    }
  });

  return lastXDays.reverse();
}

export function LastXDaysExpenses({
  expenses,
  days = 7,
}: LastXDaysExpensesProps) {
  const data = getLastXDaysExpenses(expenses, days);
  console.log("LastXDaysExpenses", { data, expenses });
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart
        data={data}
        margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
      >
        <XAxis
          dataKey="date"
          tickFormatter={(date) =>
            format(parseISO(date), "dd/MM", { locale: ptBR })
          }
        />
        <YAxis hide={true} />
        <Tooltip
          formatter={(value: number) => formatCurrency(value)}
          labelFormatter={(date) =>
            format(parseISO(date), "dd/MM/yyyy", { locale: ptBR })
          }
        />
        <Line type="monotone" dataKey="total" stroke="#8884d8" />
      </LineChart>
    </ResponsiveContainer>
  );
}
