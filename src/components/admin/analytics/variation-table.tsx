import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CategoryAnalyticsRow } from "@/lib/analytics/category-analytics";
import { formatCurrency } from "@/lib/utils";

type VariationTableProps = {
  title: string;
  description: string;
  variations: CategoryAnalyticsRow[];
  showPercentageOnly?: boolean;
};

export function VariationTable({
  title,
  description,
  variations,
  showPercentageOnly = false,
}: VariationTableProps) {
  if (!variations.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">Categoria</th>
              {!showPercentageOnly ? (
                <>
                  <th className="px-4 py-2 text-right font-medium">
                    Último mês
                  </th>
                  <th className="px-4 py-2 text-right font-medium">
                    Média histórica
                  </th>
                  <th className="px-4 py-2 text-right font-medium">
                    Diferença
                  </th>
                </>
              ) : null}
              <th className="px-4 py-2 text-right font-medium">Diferença %</th>
            </tr>
          </thead>
          <tbody>
            {variations.map(variation => (
              <tr
                key={variation.name}
                className="border-t border-border/50 transition hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-medium">{variation.name}</td>
                {!showPercentageOnly ? (
                  <>
                    <td className="px-4 py-2 text-right">
                      {formatCurrency(variation.currentMonthValue)}
                    </td>
                    <td className="px-4 py-2 text-right text-muted-foreground">
                      {formatCurrency(variation.historicalAverage)}
                    </td>
                    <td className="px-4 py-2 text-right font-medium">
                      {formatCurrency(variation.absoluteChange)}
                    </td>
                  </>
                ) : null}
                <td className="px-4 py-2 text-right text-muted-foreground">
                  {variation.percentageChange === null
                    ? "—"
                    : `${variation.percentageChange > 0 ? "+" : ""}${variation.percentageChange.toFixed(1)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
