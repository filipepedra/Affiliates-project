"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { XCircle, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { useCurrentUser } from "@/hooks/use-current-user";

function ConnectBankErrorPage() {
  const router = useRouter();
  const { connectBank, isConnecting } = useBankConnection();
  const { user } = useCurrentUser();

  const handleTryAgain = () => {
    if (!user) {
      router.push("/sign-in");
      return;
    }
    connectBank(user.cpfNumbers);
  };

  const handleGoBack = () => {
    router.push("/conectar-banco");
  };

  return (
    <DashboardShell>
      <div className="mx-auto max-w-2xl">
        <Card>
          <CardHeader>
            <CardTitle>Erro na Conexão Bancária</CardTitle>
            <CardDescription>
              Não foi possível conectar com seu banco
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-6">
            <div className="flex flex-col items-center text-center">
              <XCircle className="h-16 w-16 text-destructive mb-4" />

              <Alert variant="destructive" className="mt-2 mb-6">
                <AlertTitle>Falha na Conexão</AlertTitle>
                <AlertDescription>
                  <p className="text-sm text-pretty">
                    Ocorreu um problema ao conectar com seu banco via Open
                    Finance. Isso pode acontecer devido a instabilidade
                    temporária nos serviços bancários ou problemas de
                    conectividade.
                  </p>
                </AlertDescription>
              </Alert>

              <div className="space-y-3 text-sm text-muted-foreground max-w-md">
                <p>Possíveis causas:</p>
                <ul className="text-left space-y-1">
                  <li>• Instabilidade temporária no sistema do banco</li>
                  <li>• Problemas de conectividade</li>
                  <li>• Serviços de Open Finance indisponíveis</li>
                  <li>• Sessão expirada durante o processo</li>
                </ul>
              </div>
            </div>
          </CardContent>

          <div className="flex justify-center gap-4 p-6">
            <Button
              variant="outline"
              onClick={handleGoBack}
              disabled={isConnecting}
            >
              Voltar
            </Button>
            <Button
              onClick={handleTryAgain}
              loading={isConnecting}
              className="gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Tentar Novamente
            </Button>
          </div>
        </Card>

        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-lg">Precisa de ajuda?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>Se o problema persistir, recomendamos:</p>
            <ul className="space-y-1">
              <li>• Aguardar alguns minutos e tentar novamente</li>
              <li>• Verificar se o banco está em manutenção</li>
              <li>• Tentar em um horário diferente</li>
              <li>• Verificar sua conexão com a internet</li>
            </ul>
            <p className="mt-4 text-xs">
              O Open Finance é um sistema regulado pelo Banco Central do Brasil
              que permite o compartilhamento seguro de dados financeiros entre
              instituições.
            </p>
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}

export default withAuth(ConnectBankErrorPage);
