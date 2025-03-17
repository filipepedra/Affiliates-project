"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BanknoteIcon, PlusCircle, RefreshCw, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

// Mock data - would come from API in real application
const connectedBanks = [
  {
    id: "1",
    bankName: "Banco do Brasil",
    accountType: "Conta Corrente",
    accountNumber: "****1234",
    balance: 5678.9,
    color: "#0070af",
    connected: true,
    lastUpdated: "2023-07-30T14:30:00Z",
  },
  {
    id: "2",
    bankName: "Nubank",
    accountType: "Conta Digital",
    accountNumber: "****5678",
    balance: 1234.56,
    color: "#820ad1",
    connected: true,
    lastUpdated: "2023-07-30T15:45:00Z",
  },
  {
    id: "3",
    bankName: "Itaú",
    accountType: "Conta Poupança",
    accountNumber: "****9012",
    balance: 9876.54,
    color: "#ec7000",
    connected: true,
    lastUpdated: "2023-07-30T12:15:00Z",
  },
];

export function ConnectedBanksList() {
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [banks, setBanks] = useState(connectedBanks);
  const { toast } = useToast();

  const handleRefreshBank = (bankId: string) => {
    setRefreshing(bankId);

    // Simulate API call to refresh bank data
    setTimeout(() => {
      setRefreshing(null);
      toast({
        title: "Dados atualizados",
        description: "Os dados bancários foram atualizados com sucesso.",
      });
    }, 2000);
  };

  const handleDisconnectBank = (bankId: string) => {
    // Simulate API call to disconnect bank
    setBanks(banks.filter((bank) => bank.id !== bankId));

    toast({
      title: "Banco desconectado",
      description: "O banco foi desconectado com sucesso.",
    });
  };

  const formatLastUpdated = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Bancos Conectados</CardTitle>
          <CardDescription>
            Gerencie suas conexões bancárias via Open Finance
          </CardDescription>
        </div>
        <Button asChild>
          <Link href="/conectar-banco">
            <PlusCircle className="mr-2 h-4 w-4" />
            Conectar novo banco
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {banks.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <h3 className="mb-2 text-lg font-medium">
                Nenhum banco conectado
              </h3>
              <p className="mb-4 text-sm text-muted-foreground">
                Conecte seu primeiro banco para começar a gerenciar suas
                finanças.
              </p>
              <Button asChild>
                <Link href="/conectar-banco">
                  <PlusCircle className="mr-2 h-4 w-4" />
                  Conectar banco
                </Link>
              </Button>
            </div>
          ) : (
            banks.map((bank) => (
              <div key={bank.id} className="rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-4">
                    <div
                      className="rounded-full p-2"
                      style={{ backgroundColor: bank.color }}
                    >
                      <BanknoteIcon className="h-5 w-5 text-white" />
                    </div>
                    <div>
                      <p className="font-medium">{bank.bankName}</p>
                      <p className="text-sm text-muted-foreground">
                        {bank.accountType} • {bank.accountNumber}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Última atualização:{" "}
                        {formatLastUpdated(bank.lastUpdated)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={refreshing === bank.id}
                      onClick={() => handleRefreshBank(bank.id)}
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${refreshing === bank.id ? "animate-spin" : ""}`}
                      />
                      <span className="sr-only">Atualizar</span>
                    </Button>

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="outline" size="icon">
                          <Trash2 className="h-4 w-4 text-destructive" />
                          <span className="sr-only">Desconectar</span>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Desconectar banco</AlertDialogTitle>
                          <AlertDialogDescription>
                            Tem certeza que deseja desconectar {bank.bankName}?
                            Você perderá acesso aos dados deste banco.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => handleDisconnectBank(bank.id)}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Desconectar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
