"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Layout } from "@/components/layout";
import { CheckCircle, Loader2 } from "lucide-react";
import { useConsents } from "@/hooks/use-consents";
import { useCurrentUser } from "@/hooks/use-current-user";

function CallbackPage() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const { syncConsentsAsync } = useConsents();
  const [status, setStatus] = useState<"loading" | "success">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const handleCallback = async () => {
      // Limpar banco selecionado do localStorage
      localStorage.removeItem("selectedBank");

      // Sincronizar consentimentos se o usuário estiver disponível
      if (user?.cpfNumbers && user.cpfNumbers.length > 0) {
        try {
          // Sincronizar com o primeiro CPF disponível
          await syncConsentsAsync(user.cpfNumbers[0]);
        } catch (error) {
          console.error("Erro ao sincronizar consentimentos:", error);
          // Continuar mesmo se houver erro na sincronização
        }
      }

      setStatus("success");
      setMessage("Conexão bancária autorizada com sucesso!");

      // Redirecionar para página de conexões após 2 segundos
      setTimeout(() => {
        router.push("/conexoes-bancos");
      }, 2000);
    };

    handleCallback();
  }, [router, user, syncConsentsAsync]);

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
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              {status === "loading" && "Processando autorização..."}
              {status === "success" && "Autorização concluída!"}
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
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default CallbackPage;
