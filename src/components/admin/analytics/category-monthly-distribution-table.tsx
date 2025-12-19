import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";

export type CategoryMonthlySnapshot = {
  name: string;
  amount: number;
  expensesPercent: number;
  salaryPercent: number;
};

type CategoryMonthlyDistributionTableProps = {
  categories: CategoryMonthlySnapshot[];
};

export function CategoryMonthlyDistributionTable({
  categories,
}: CategoryMonthlyDistributionTableProps) {
  if (!categories.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Gasto por categoria</CardTitle>
        <CardDescription>
          Totais acumulados, % sobre gastos e % sobre salário do último mês
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Categoria</th>
              <th className="px-4 py-2 text-right font-medium">Total (mês)</th>
              <th className="px-4 py-2 text-right font-medium">% gastos</th>
              <th className="px-4 py-2 text-right font-medium">
                % salário (último mês)
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map(category => (
              <tr
                key={category.name}
                className="border-t border-border/50 transition hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-medium">{category.name}</td>
                <td className="px-4 py-2 text-right">
                  {formatCurrency(category.amount)}
                </td>
                <td className="px-4 py-2 text-right text-muted-foreground">
                  {category.expensesPercent.toFixed(1)}%
                </td>
                <td className="px-4 py-2 text-right text-muted-foreground">
                  {category.salaryPercent > 0
                    ? `${category.salaryPercent.toFixed(1)}%`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
