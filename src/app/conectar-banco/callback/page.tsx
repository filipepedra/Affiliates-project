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
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { useRouter } from "next/navigation";

type Status = "loading" | "success" | "error";

function ConnectBankCallbackPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { completeConnection, isCompleting, completeError } =
    useBankConnection();

  useEffect(() => {
    // Get parameters from URL
    const bankId = searchParams.get("bank_id");
    const consentId = searchParams.get("consent_id");
    const callbackStatus = searchParams.get("status");

    if (!bankId || !consentId || callbackStatus !== "approved") {
      return;
    }

    completeConnection({ bankId, consentId });
  }, [searchParams, completeConnection]);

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
        return "Banco conectado com sucesso! Redirecionando para o dashboard...";
    }
  }, [completeError, isCompleting, status]);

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
                <Loader2 className="h-16 w-16 animate-spin text-primary mb-4" />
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
          {(status === "error" || status === "success") && (
            <div className="flex justify-center p-6">
              <Button onClick={() => router.push("/")}>
                Voltar para o Dashboard
              </Button>
            </div>
          )}
        </Card>
      </div>
    </DashboardShell>
  );
}

export default withAuth(ConnectBankCallbackPage);
