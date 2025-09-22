"use client";

import { useAccounts } from "@/hooks/use-accounts";
import { BankLogo } from "@/components/bank-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowUpRight } from "lucide-react";

const removeLeadingZeros = (number: string) => {
  return number.replace(/^0+/, "");
};

export function BankAccountsOverview() {
  const { accounts } = useAccounts();

  const totalBalance = accounts.reduce(
    (acc, account) => acc + account.balance.available,
    0
  );

  if (accounts.length === 0) {
    return (
      <div className="col-span-1 md:col-span-2">
        <Card className="bg-muted shadow-none">
          <CardHeader>
            <CardTitle>Contas Bancárias</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Nenhuma conta conectada
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="col-span-1 md:col-span-2">
      <Card className="bg-muted shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center justify-center relative">
            <div className="flex flex-col items-center">
              <span className="text-lg font-light pt-2">Saldo total</span>
              <span className="text-3xl font-bold">
                R${" "}
                {totalBalance.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                })}
              </span>
            </div>
            <ArrowUpRight className="h-6 w-6 text-black absolute top-0 right-0" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {accounts.map(account => {
              return (
                <div
                  key={account.id}
                  className="flex items-center justify-between rounded-lg border p-4 bg-white transition-all"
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
    </div>
  );
}
