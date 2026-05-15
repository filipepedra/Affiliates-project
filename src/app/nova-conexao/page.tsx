"use client";

import { useRouter } from "next/navigation";
import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Image from "next/image";

function NovaConexaoPage() {
  const router = useRouter();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();

  const handleConnectBank = () => {
    // Redirecionar para a página de selecionar banco
    router.push("/nova-conexao/selecionar-banco");
  };

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader titleText="Nova conexão" backButtonFunction={safeBack} />
      )}
      <div className="mx-auto max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border">
          <CardHeader className="text-center pt-8 px-0 lg:px-6">
            <div className="flex justify-center mb-8">
              <div className="w-48 h-16 flex items-center justify-center">
                <Image
                  src="/open-finance/marca_open_finance.svg"
                  alt="Open Finance"
                  width={192}
                  height={64}
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              Nova conexão
            </CardTitle>
            <p className="text-muted-foreground mt-2">
              A conexão será feita com a segurança do{" "}
              <a
                href="https://openfinancebrasil.org.br/conheca-o-open-finance/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline font-medium"
              >
                Open Finance
              </a>
              , protocolo do Banco Central do Brasil
            </p>
          </CardHeader>

          <CardContent className="px-0 lg:px-6">
            <Button
              onClick={handleConnectBank}
              className="w-full mt-6"
              size="lg"
            >
              Conectar banco
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default withAuth(NovaConexaoPage);
