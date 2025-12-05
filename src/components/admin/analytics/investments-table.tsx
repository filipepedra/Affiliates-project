import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AdminInvestmentMonthlyData } from "@/hooks/use-admin-investments";
import { formatCurrency } from "@/lib/utils";

type InvestmentsTableProps = {
  data: AdminInvestmentMonthlyData[];
};

export function InvestmentsTable({ data }: InvestmentsTableProps) {
  if (!data.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Investimentos x Resgates</CardTitle>
        <CardDescription>
          Valores marcados como investimento nos últimos 6 meses
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-4 py-2 font-medium">&nbsp;</th>
              {data.map(item => (
                <th
                  key={item.month}
                  className="px-4 py-2 text-right font-medium"
                >
                  {item.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border/50">
              <td className="px-4 py-2 font-medium">Investido</td>
              {data.map(item => (
                <td
                  key={`${item.month}-invested`}
                  className="px-4 py-2 text-right"
                >
                  {formatCurrency(item.invested)}
                </td>
              ))}
            </tr>
            <tr className="border-t border-border/50">
              <td className="px-4 py-2 font-medium">Resgatado</td>
              {data.map(item => (
                <td
                  key={`${item.month}-rescued`}
                  className="px-4 py-2 text-right"
                >
                  {formatCurrency(item.rescued)}
                </td>
              ))}
            </tr>
            <tr className="border-t border-border/50">
              <td className="px-4 py-2 font-medium">Total</td>
              {data.map(item => (
                <td
                  key={`${item.month}-net`}
                  className="px-4 py-2 text-right font-medium"
                >
                  {formatCurrency(item.net)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
