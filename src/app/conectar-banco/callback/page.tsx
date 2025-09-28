"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";

function CallbackPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading"
  );
  const [message, setMessage] = useState("");

  useEffect(() => {
    const handleCallback = async () => {
      try {
        // Verificar parâmetros da URL
        const code = searchParams.get("code");
        const state = searchParams.get("state");
        const error = searchParams.get("error");
        const errorDescription = searchParams.get("error_description");

        if (error) {
          setStatus("error");
          setMessage(errorDescription || "Erro na autorização do banco");
          toast.error("Erro na autorização do banco");
          return;
        }

        if (!code) {
          setStatus("error");
          setMessage("Código de autorização não encontrado");
          toast.error("Código de autorização não encontrado");
          return;
        }

        // Aqui você processaria o código de autorização
        // Por enquanto, simular sucesso
        setStatus("success");
        setMessage("Conexão bancária autorizada com sucesso!");
        toast.success("Conexão bancária autorizada com sucesso!");

        // Redirecionar para página de conexões após 3 segundos
        setTimeout(() => {
          router.push("/conexoes-bancos");
        }, 3000);
      } catch (error) {
        setStatus("error");
        setMessage("Erro ao processar autorização");
        toast.error("Erro ao processar autorização");
      }
    };

    handleCallback();
  }, [searchParams, router]);

  const handleGoBack = () => {
    router.push("/conexoes-bancos");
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
              <div className="text-center">
                <Button onClick={handleGoBack} className="w-full">
                  Voltar às conexões
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default CallbackPage;
