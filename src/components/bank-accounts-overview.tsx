"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { BanknoteIcon as Bank } from "lucide-react";

// Mock data - would come from API in real application
const bankAccounts = [
  {
    id: "1",
    bankName: "Banco do Brasil",
    accountType: "Conta Corrente",
    accountNumber: "****1234",
    balance: 5678.9,
    color: "#0070af",
  },
  {
    id: "2",
    bankName: "Nubank",
    accountType: "Conta Digital",
    accountNumber: "****5678",
    balance: 1234.56,
    color: "#820ad1",
  },
  {
    id: "3",
    bankName: "Itaú",
    accountType: "Conta Poupança",
    accountNumber: "****9012",
    balance: 9876.54,
    color: "#ec7000",
  },
];

export function BankAccountsOverview() {
  const { toast } = useToast();

  const totalBalance = bankAccounts.reduce(
    (acc, account) => acc + account.balance,
    0,
  );

  const handleRefresh = () => {
    toast({
      title: "Atualizando saldos...",
      description: "Estamos atualizando os saldos das suas contas.",
    });
  };

  return (
    <Card className="col-span-1 md:col-span-2">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Contas Bancárias</CardTitle>
          <CardDescription>Gerencia suas contas conectadas</CardDescription>
        </div>
        <button
          onClick={handleRefresh}
          className="text-sm text-muted-foreground underline"
        >
          Atualizar saldos
        </button>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all">
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todas</TabsTrigger>
            {bankAccounts.map((account) => (
              <TabsTrigger key={account.id} value={account.id}>
                {account.bankName}
              </TabsTrigger>
            ))}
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
                {bankAccounts.map((account) => (
                  <div
                    key={account.id}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex items-center space-x-4">
                      <div
                        className="rounded-full p-2"
                        style={{ backgroundColor: account.color }}
                      >
                        <Bank className="h-5 w-5 text-white" />
                      </div>
                      <div>
                        <p className="font-medium">{account.bankName}</p>
                        <p className="text-sm text-muted-foreground">
                          {account.accountType} • {account.accountNumber}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">
                        R${" "}
                        {account.balance.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>
          {bankAccounts.map((account) => (
            <TabsContent key={account.id} value={account.id}>
              <div>
                <h3 className="mb-4 text-lg font-semibold">
                  {account.bankName}
                </h3>
                <div className="rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">
                        {account.accountType} • {account.accountNumber}
                      </p>
                      <p className="mt-2 text-2xl font-bold">
                        R${" "}
                        {account.balance.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div
                      className="rounded-full p-3"
                      style={{ backgroundColor: account.color }}
                    >
                      <Bank className="h-6 w-6 text-white" />
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}
