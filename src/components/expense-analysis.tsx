import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import {
  getAverageExpensesByDayOfWeek,
  getAverageExpensesByDayOfMonth,
  getWeekByWeekProgression,
  getDayOfWeekProgression,
} from "@/lib/transactions/analysis";
import { formatCurrency } from "@/lib/utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface ExpenseAnalysisProps {
  transactions: SerializedTransaction[];
}

export function ExpenseAnalysis({ transactions }: ExpenseAnalysisProps) {
  const dayOfWeekAverages = getAverageExpensesByDayOfWeek(transactions);
  const dayOfMonthAverages = getAverageExpensesByDayOfMonth(transactions);
  const weekProgression = getWeekByWeekProgression(transactions);
  const dayProgression = getDayOfWeekProgression(transactions);

  const weekDays = [
    "Domingo",
    "Segunda",
    "Terça",
    "Quarta",
    "Quinta",
    "Sexta",
    "Sábado",
  ];

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle>Média de Gastos por Dia da Semana</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {dayOfWeekAverages.map(({ day, average, count }) => (
              <div key={day} className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {weekDays[day]}
                </span>
                <div className="text-right">
                  <div className="font-medium">{formatCurrency(average)}</div>
                  <div className="text-xs text-muted-foreground">
                    {count} transações
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Média de Gastos por Dia do Mês</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {dayOfMonthAverages.map(({ day, average, count }) => (
              <div key={day} className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Dia {day}</span>
                <div className="text-right">
                  <div className="font-medium">{formatCurrency(average)}</div>
                  <div className="text-xs text-muted-foreground">
                    {count} transações
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Progressão Semanal</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {weekProgression.map(({ week, total, formattedDate }) => (
              <div key={week} className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {formattedDate}
                </span>
                <div className="font-medium">{formatCurrency(total)}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Progressão Diária</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {dayProgression.map(({ date, total, formattedDate }) => (
              <div key={date} className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {formattedDate}
                </span>
                <div className="font-medium">{formatCurrency(total)}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Gráfico de Gastos por Dia da Semana</CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={dayOfWeekAverages}>
              <XAxis dataKey="day" tickFormatter={(day) => weekDays[day]} />
              <YAxis />
              <Tooltip formatter={(value: number) => formatCurrency(value)} />
              <Bar dataKey="average" fill="#8884d8" />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}
