"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { useAccounts } from "@/hooks/use-accounts";
import { useToast } from "@/hooks/use-toast";
import { RefreshCw } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getBankNameDetails } from "@/lib/bank-helper";

const removeLeadingZeros = (number: string) => {
  return number.replace(/^0+/, "");
};

export function BankAccountsOverview() {
  const { toast } = useToast();
  const { accounts, syncAccountBalance, isSyncingBalance } = useAccounts();

  const totalBalance = accounts.reduce(
    (acc, account) => acc + account.availableAmount,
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
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Contas Bancárias</CardTitle>
          <CardDescription>Gerencia suas contas conectadas</CardDescription>
        </div>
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
        <Tabs defaultValue="all">
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todas</TabsTrigger>
            {accounts.map((account) => {
              const bankDetails = getBankNameDetails(
                account.brandName,
                account.compeCode,
              );
              return (
                <TabsTrigger key={account.accountId} value={account.accountId}>
                  {bankDetails.shortName}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <TabsContent value="all">
            <div>
              <h3 className="mb-4 text-lg font-semibold">
                Saldo total: R${" "}
                {totalBalance.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                })}
              </h3>
              <div className="space-y-4">
                {accounts.map((account) => {
                  const bankDetails = getBankNameDetails(
                    account.brandName,
                    account.compeCode,
                  );
                  return (
                    <div
                      key={account.accountId}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div className="flex items-center space-x-4">
                        <Avatar className="h-10 w-10">
                          {account.consent.organizationLogo && (
                            <AvatarImage
                              src={account.consent.organizationLogo}
                              alt={bankDetails.longName}
                            />
                          )}
                          <AvatarFallback>
                            {bankDetails.shortName
                              ?.split(" ")
                              .map((n: string) => n[0])
                              .join("")}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <p className="font-medium">{bankDetails.longName}</p>
                          <p className="text-sm text-muted-foreground">
                            {account.compeCode} •{" "}
                            {removeLeadingZeros(account.number)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">
                          R${" "}
                          {account.availableAmount.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </TabsContent>
          {accounts.map((account) => {
            const bankDetails = getBankNameDetails(
              account.brandName,
              account.compeCode,
            );
            return (
              <TabsContent key={account.accountId} value={account.accountId}>
                <div>
                  <h3 className="mb-4 text-lg font-semibold">
                    {bankDetails.longName}
                  </h3>
                  <div className="rounded-lg border p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-muted-foreground">
                          {account.compeCode} •{" "}
                          {removeLeadingZeros(account.number)}
                        </p>
                        <p className="mt-2 text-2xl font-bold">
                          R${" "}
                          {account.availableAmount.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                      <Avatar className="h-12 w-12">
                        {account.consent.organizationLogo && (
                          <AvatarImage
                            src={account.consent.organizationLogo}
                            alt={bankDetails.longName}
                          />
                        )}
                        <AvatarFallback>
                          {bankDetails.shortName
                            ?.split(" ")
                            .map((n: string) => n[0])
                            .join("")}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                  </div>
                </div>
              </TabsContent>
            );
          })}
        </Tabs>
      </CardContent>
    </Card>
  );
}
