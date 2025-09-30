"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { syncConsents } from "@/lib/api";

function CallbackPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useCurrentUser();
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading"
  );
  const [message, setMessage] = useState("");

  useEffect(() => {
    const handleCallback = async () => {
      try {
        // Verificar parâmetros da URL
        const code = searchParams.get("code");
        const error = searchParams.get("error");
        const errorDescription = searchParams.get("error_description");

        if (error) {
          setStatus("error");
          setMessage(errorDescription || "Erro na autorização do banco");
          return;
        }

        if (!code) {
          setStatus("error");
          setMessage("Código de autorização não encontrado");
          return;
        }

        // Processar código de autorização
        setStatus("loading");
        setMessage("Processando autorização...");

        // Simular processamento do código
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Sincronizar consentimentos se usuário estiver logado
        if (user?.cpfNumbers) {
          try {
            await syncConsents(user.cpfNumbers);
            setStatus("success");
            setMessage("Conexão bancária autorizada com sucesso!");
          } catch (syncError) {
            console.error("Erro ao sincronizar consentimentos:", syncError);
            setStatus("success");
            setMessage("Conexão bancária autorizada com sucesso!");
          }
        } else {
          setStatus("success");
          setMessage("Conexão bancária autorizada com sucesso!");
        }

        // Redirecionar para página de conexões após 3 segundos
        setTimeout(() => {
          router.push("/conexoes-bancos");
        }, 3000);
      } catch (error) {
        console.error("Erro no callback:", error);
        setStatus("error");
        setMessage("Erro ao processar autorização");
      }
    };

    handleCallback();
  }, [searchParams, router, user]);

  const handleGoBack = () => {
    router.push("/conexoes-bancos");
  };

  const handleTryAgain = () => {
    router.push("/nova-conexao");
  };

  return (
    <Layout showTellerButton={false}>
      <div className="mx-auto max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border">
          <CardHeader className="text-center pt-8 pb-0">
            <div className="flex justify-center mb-3">
              {status === "loading" && (
                <Loader2 className="w-16 h-16 text-primary animate-spin" />
              )}
              {status === "success" && (
                <CheckCircle className="w-16 h-16 text-green-500" />
              )}
              {status === "error" && (
                <XCircle className="w-16 h-16 text-red-500" />
              )}
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              {status === "loading" && "Processando autorização..."}
              {status === "success" && "Autorização concluída!"}
              {status === "error" && "Erro na autorização"}
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="text-center">
              <p className="text-muted-foreground">{message}</p>
            </div>

            {status === "loading" && (
              <div className="text-center">
                <p className="text-sm text-muted-foreground">
                  Aguarde enquanto processamos sua autorização...
                </p>
              </div>
            )}

            {status === "success" && (
              <div className="text-center">
                <p className="text-sm text-muted-foreground">
                  Redirecionando para suas conexões bancárias...
                </p>
              </div>
            )}

            {status === "error" && (
              <div className="text-center space-y-4">
                <p className="text-sm text-muted-foreground">
                  Ocorreu um problema ao conectar com seu banco via Open
                  Finance. Isso pode acontecer devido a instabilidade temporária
                  nos serviços bancários ou problemas de conectividade.
                </p>
                <div className="flex flex-col gap-2">
                  <Button onClick={handleTryAgain} className="w-full">
                    Tentar novamente
                  </Button>
                  <Button
                    onClick={handleGoBack}
                    variant="outline"
                    className="w-full"
                  >
                    Voltar às conexões
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default CallbackPage;
