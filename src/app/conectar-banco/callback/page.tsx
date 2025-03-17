"use client";

import { useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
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

type Status = "loading" | "success" | "error";

// Example callback URL:
// http://localhost:3000/conectar-banco/callback?state=(consentId)&ticket=(token)
function ConnectBankCallbackPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { completeConnection, isCompleting, completeError } =
    useBankConnection();
  const consentId = useMemo(() => searchParams.get("state"), [searchParams]);

  // TODO: figure out why this is called twice
  useEffect(() => {
    if (!consentId) {
      toast({
        title: "Erro",
        description: "Não foi possível encontrar o consentimento.",
        variant: "destructive",
      });
      return;
    }

    console.log("completeConnection", consentId);
    completeConnection({ consentId });
  }, [completeConnection, consentId]);

  const status: Status = useMemo(() => {
    if (completeError) return "error";
    if (isCompleting) return "loading";
    return "success";
  }, [completeError, isCompleting]);

  const message = useMemo(() => {
    switch (status) {
      case "error":
        return (
          completeError?.message ||
          "Ocorreu um erro ao processar a conexão. Tente novamente."
        );
      case "loading":
        return "Processando sua conexão bancária...";
      case "success":
        return "Banco conectado com sucesso!";
    }
  }, [completeError?.message, status]);

  return (
    <DashboardShell>
      <div className="mx-auto max-w-md">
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
                  onClick={() => router.push("/conectar-banco")}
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
    </DashboardShell>
  );
}

export default withAuth(ConnectBankCallbackPage);
