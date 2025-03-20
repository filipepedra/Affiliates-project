"use client";

import { useEffect, useMemo } from "react";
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
import { CheckCircle2, XCircle } from "lucide-react";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { useRouter } from "next/navigation";
import { toast } from "@/hooks/use-toast";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useConsents } from "@/hooks/use-consents";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

type Status = "loading" | "success" | "error";

// Example callback URL:
// http://localhost:3000/conectar-banco/callback?state=(consentId)&ticket=(token)
function ConnectBankCallbackPage() {
  const router = useRouter();
  const { connectBank, isConnecting } = useBankConnection();
  const { user } = useCurrentUser();

  const {
    consents,
    isLoadingConsents,
    syncConsents,
    isSyncingConsents,
    syncConsentsError,
  } = useConsents();

  useEffect(() => {
    if (syncConsentsError) {
      console.error("Error fetching consents:", syncConsentsError);
      toast({
        title: "Erro",
        description: "Não foi possível carregar as conexões bancárias.",
        variant: "destructive",
      });
    }
  }, [syncConsentsError]);

  const handleConnectBank = () => {
    if (!user) {
      // Should never happen
      throw new Error("User not found");
    }

    connectBank(user.cpfNumbers);
  };

  useEffect(() => {
    if (user?.cpfNumbers) {
      syncConsents(user.cpfNumbers);
    }
  }, [syncConsents, user?.cpfNumbers]);

  const status: Status = useMemo(() => {
    if (syncConsentsError) return "error";
    if (isSyncingConsents) return "loading";
    return "success";
  }, [syncConsentsError, isSyncingConsents]);

  const message = useMemo(() => {
    switch (status) {
      case "error":
        return (
          syncConsentsError?.message ||
          "Ocorreu um erro ao processar a conexão. Tente novamente."
        );
      case "loading":
        return "Processando sua conexão bancária...";
      case "success":
        return "Banco conectado com sucesso!";
    }
  }, [syncConsentsError?.message, status]);

  return (
    <DashboardShell>
      <div className="mx-auto max-w-2xl">
        <Card>
          <CardHeader>
            <CardTitle>Conexão Bancária</CardTitle>
            <CardDescription>
              Processando sua solicitação de conexão
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-6">
            {status === "loading" && (
              <div className="flex flex-col items-center text-center">
                <Spinner size="xl" className="mb-4" />
                <p>{message}</p>
              </div>
            )}

            {status === "success" && (
              <div className="flex flex-col items-center text-center">
                <CheckCircle2 className="h-16 w-16 text-green-500 mb-4" />
                <p>{message}</p>
              </div>
            )}

            {status === "error" && (
              <div className="flex flex-col items-center text-center">
                <XCircle className="h-16 w-16 text-destructive mb-4" />
                <Alert variant="destructive" className="mt-2">
                  <AlertTitle>Erro</AlertTitle>
                  <AlertDescription>{message}</AlertDescription>
                </Alert>
              </div>
            )}
          </CardContent>
          <div className="flex justify-center gap-4 p-6">
            {status != "loading" && (
              <>
                <Button
                  variant="secondary"
                  loading={isConnecting}
                  onClick={handleConnectBank}
                >
                  {status === "success"
                    ? "Conectar Novo Banco"
                    : "Tentar novamente"}
                </Button>
                {status === "success" && (
                  <Button onClick={() => router.push("/")}>Começar!</Button>
                )}
              </>
            )}
          </div>
        </Card>
      </div>
      <div className="mx-auto max-w-2xl mt-4 md:mt-8">
        <Card>
          <CardHeader>
            <CardTitle>Conexões Disponíveis</CardTitle>
            <CardDescription>
              Lista de conexões bancárias ativas
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingConsents || isSyncingConsents ? (
              <div className="flex justify-center py-4">
                <Spinner size="lg" />
              </div>
            ) : consents?.length === 0 ? (
              <div className="text-center py-4 text-muted-foreground">
                Nenhuma conexão bancária encontrada
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Banco</TableHead>
                    <TableHead>Data de Criação</TableHead>
                    <TableHead className="text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {consents.map((consent) => (
                    <TableRow key={consent.consentId}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            {consent.organizationLogo && (
                              <AvatarImage
                                src={consent.organizationLogo}
                                alt={consent.organizationName ?? ""}
                              />
                            )}
                            <AvatarFallback>
                              {consent.organizationName
                                ?.split(" ")
                                .map((n: string) => n[0])
                                .join("")}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-medium">
                            {consent.organizationName ?? "-"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {format(
                          new Date(consent.creationDateTime),
                          "dd/MM/yyyy HH:mm",
                          {
                            locale: ptBR,
                          },
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant={
                            consent.status === "AUTHORISED"
                              ? "success"
                              : "secondary"
                          }
                        >
                          {consent.status === "AUTHORISED"
                            ? "Ativo"
                            : "Pendente"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}

export default withAuth(ConnectBankCallbackPage);
