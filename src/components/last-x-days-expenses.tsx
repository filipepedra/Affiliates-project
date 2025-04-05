import { formatCurrency } from "@/lib/utils";
import { format, subDays } from "date-fns";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface LastXDaysExpensesProps {
  expenses: { date: string; total: number }[];
  days?: number;
}

function getLastXDaysExpenses(
  expenses: { date: string; total: number }[],
  days: number,
) {
  if (expenses.length > 0) return expenses;

  const today = new Date();
  const lastXDays = Array.from({ length: days }, (_, i) => {
    const date = subDays(today, i);
    return { date: format(date, "yyyy-MM-dd"), total: 0 };
  }).reverse();

  return lastXDays;
}

export function LastXDaysExpenses({
  expenses,
  days = 7,
}: LastXDaysExpensesProps) {
  const data = getLastXDaysExpenses(expenses, days);
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart
        data={data}
        margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
      >
        <XAxis
          dataKey="date"
          tickFormatter={(date) => format(new Date(date), "dd/MM")}
        />
        <YAxis hide={true} />
        <Tooltip formatter={(value: number) => formatCurrency(value)} />
        <Bar dataKey="total" fill="#8884d8" />
      </BarChart>
    </ResponsiveContainer>
  );
}
