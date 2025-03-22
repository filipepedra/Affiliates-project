"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAccounts } from "@/hooks/use-accounts";
import { useToast } from "@/hooks/use-toast";
import { RefreshCw } from "lucide-react";
import { BankLogo } from "@/components/bank-logo";

const removeLeadingZeros = (number: string) => {
  return number.replace(/^0+/, "");
};

export function BankAccountsOverview() {
  const { toast } = useToast();
  const { accounts, syncAccountBalance, isSyncingBalance } = useAccounts();

  const totalBalance = accounts.reduce(
    (acc, account) => acc + account.balance.available,
    0,
  );

  const handleRefresh = () => {
    accounts.forEach((account) => {
      syncAccountBalance(account.accountId);
    });
    toast({
      title: "Atualizando saldos...",
      description: "Estamos atualizando os saldos das suas contas.",
    });
  };

  if (accounts.length === 0) {
    return (
      <Card className="col-span-1 md:col-span-2">
        <CardHeader>
          <CardTitle>Contas Bancárias</CardTitle>
          <CardDescription>Nenhuma conta conectada</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="col-span-1 md:col-span-2">
      <CardHeader className="flex flex-row items-start justify-between">
        <h3 className="text-lg font-light">
          Saldo total: <br />
          <span className="text-2xl font-bold">
            R${" "}
            {totalBalance.toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
            })}
          </span>
        </h3>
        <Button
          onClick={handleRefresh}
          loading={isSyncingBalance}
          variant="ghost"
          size="sm"
          className="gap-2"
        >
          <RefreshCw
            className={`h-4 w-4 ${isSyncingBalance ? "animate-spin" : ""}`}
          />
          Atualizar saldos
        </Button>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {accounts.map((account) => {
            return (
              <div
                key={account.accountId}
                className="flex items-center justify-between rounded-lg border p-4"
              >
                <div className="flex items-center space-x-4">
                  <BankLogo
                    logo={account.organization.logo || undefined}
                    name={account.bankName.shortName}
                    size="lg"
                  />
                  <div>
                    <p className="font-medium">{account.bankName.longName}</p>
                    <p className="text-sm text-muted-foreground">
                      {account.branch.code} •{" "}
                      {removeLeadingZeros(account.branch.number)}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-medium">
                    R${" "}
                    {account.balance.available.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
