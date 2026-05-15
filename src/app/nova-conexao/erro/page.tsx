"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { XCircle, Loader2 } from "lucide-react";

function ErroPage() {
  const router = useRouter();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();
  const [status, setStatus] = useState<"loading" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const handleError = async () => {
      // Simular processamento
      await new Promise(resolve => setTimeout(resolve, 2000));

      setStatus("error");
      setMessage("");
    };

    handleError();
  }, []);

  const handleGoBack = () => {
    router.push("/conexoes-bancos");
  };

  const handleTryAgain = () => {
    router.push("/nova-conexao");
  };

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader titleText="Erro" backButtonFunction={safeBack} />
      )}
      <div className="mx-auto max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border">
          <CardHeader className="text-center pt-8 pb-0">
            <div className="flex justify-center mb-3">
              {status === "loading" && (
                <Loader2 className="w-16 h-16 text-primary animate-spin" />
              )}
              {status === "error" && (
                <XCircle className="w-16 h-16 text-red-500" />
              )}
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              {status === "loading" && "Processando autorização..."}
              {status === "error" && "Erro na autorização"}
            </CardTitle>
          </CardHeader>

          <CardContent>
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

export default ErroPage;
