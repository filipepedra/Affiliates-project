"use client";

import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PlusCircle, RefreshCw, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAccounts } from "@/hooks/use-accounts";
import { BankLogo } from "@/components/bank-logo";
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
import { Spinner } from "./ui/spinner";

export function ConnectedBanksList() {
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const { accounts, syncAccountBalance, isSyncingBalance, isLoadingAccounts } =
    useAccounts();
  const { toast } = useToast();

  const handleRefreshBank = async (accountId: string) => {
    setRefreshing(accountId);
    try {
      await syncAccountBalance(accountId);
      toast({
        title: "Dados atualizados",
        description: "Os dados bancários foram atualizados com sucesso.",
      });
    } catch {
      toast({
        title: "Erro ao atualizar",
        description: "Não foi possível atualizar os dados bancários.",
        variant: "destructive",
      });
    } finally {
      setRefreshing(null);
    }
  };

  const handleDisconnectBank = async () => {
    // TODO: Implement disconnect functionality when API is available
    toast({
      title: "Funcionalidade em desenvolvimento",
      description:
        "A funcionalidade de desconectar banco está em desenvolvimento.",
    });
  };

  const formatLastUpdated = (date: Date | null) => {
    if (!date) return "Nunca";
    return format(date, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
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
      </CardHeader>
      {/* TODO: continue fixing UI here */}
      <CardContent>
        <div className="space-y-4">
          {isLoadingAccounts ? (
            <div className="flex items-center justify-center rounded-lg border border-dashed p-8 text-center">
              <Spinner className="h-10 w-10 animate-spin" />
            </div>
          ) : accounts.length === 0 ? (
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
            accounts.map((account) => (
              <div key={account.id} className="rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-4">
                    <BankLogo
                      logo={account.organization.logo || undefined}
                      bankName={account.bankName}
                      size="lg"
                    />
                    <div>
                      <p className="font-medium">{account.bankName.longName}</p>
                      <p className="text-sm text-muted-foreground">
                        {account.type} • {account.branch.number}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Última atualização:{" "}
                        {formatLastUpdated(account.balance.updatedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={refreshing === account.id || isSyncingBalance}
                      onClick={() => handleRefreshBank(account.accountId)}
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${
                          refreshing === account.id ? "animate-spin" : ""
                        }`}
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
                            Tem certeza que deseja desconectar{" "}
                            {account.bankName.longName}? Você perderá acesso aos
                            dados deste banco.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={handleDisconnectBank}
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
