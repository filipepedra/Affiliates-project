import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AdminIncomeTransaction } from "@/hooks/use-admin-income-breakdown";
import { formatCurrency } from "@/lib/utils";

type IncomeTransactionsSectionProps = {
  periodLabel?: string;
  regularTransactions: AdminIncomeTransaction[];
  salaryTransactions: AdminIncomeTransaction[];
};

export function IncomeTransactionsSection({
  periodLabel,
  regularTransactions,
  salaryTransactions,
}: IncomeTransactionsSectionProps) {
  if (!regularTransactions.length && !salaryTransactions.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Receitas consideradas</CardTitle>
        <CardDescription>
          Transações utilizadas no cálculo do último período
          {periodLabel ? ` (${periodLabel})` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <IncomeTable
          title="Créditos gerais"
          emptyMessage="Nenhum crédito encontrado no período"
          transactions={regularTransactions}
        />
        <IncomeTable
          title="Salários (same holder)"
          emptyMessage="Nenhum salário encontrado no período"
          transactions={salaryTransactions}
        />
      </CardContent>
    </Card>
  );
}

function IncomeTable({
  title,
  transactions,
  emptyMessage,
}: {
  title: string;
  transactions: AdminIncomeTransaction[];
  emptyMessage: string;
}) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{title}</div>
      {transactions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-4 py-2">Data</th>
                <th className="px-4 py-2">Descrição</th>
                <th className="px-4 py-2">Categoria</th>
                <th className="px-4 py-2 text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map(tx => (
                <tr
                  key={tx.id}
                  className="border-t border-border/50 transition hover:bg-muted/40"
                >
                  <td className="px-4 py-2">
                    {new Date(tx.transactionDateTime).toLocaleDateString(
                      "pt-BR"
                    )}
                  </td>
                  <td className="px-4 py-2 font-medium">
                    {tx.transactionName || "Transação"}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {tx.category ?? "—"}
                  </td>
                  <td className="px-4 py-2 text-right font-medium">
                    {formatCurrency(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
