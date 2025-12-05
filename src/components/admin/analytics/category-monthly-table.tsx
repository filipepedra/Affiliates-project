import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CategoryAnalyticsRow } from "@/lib/analytics/category-analytics";
import { formatCurrency } from "@/lib/utils";

type CategoryMonth = { key: string; label: string };

type CategoryMonthlyTableProps = {
  months: CategoryMonth[];
  rows: CategoryAnalyticsRow[];
};

export function CategoryMonthlyTable({
  months,
  rows,
}: CategoryMonthlyTableProps) {
  if (!rows.length || !months.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Média mensal por categoria</CardTitle>
        <CardDescription>
          Comparativo dos últimos 6 ciclos monitorados
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Categoria</th>
              {months.map(month => (
                <th
                  key={month.key}
                  className="px-4 py-2 text-right font-medium"
                >
                  {month.label}
                </th>
              ))}
              <th className="px-4 py-2 text-right font-medium">Média</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr
                key={row.name}
                className="border-t border-border/50 transition hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-medium">{row.name}</td>
                {months.map((_, index) => (
                  <td
                    key={`${row.name}-${index}`}
                    className="px-4 py-2 text-right"
                  >
                    {formatCurrency(row.monthlyValues[index] || 0)}
                  </td>
                ))}
                <td className="px-4 py-2 text-right font-medium">
                  {formatCurrency(row.monthlyAverage)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
