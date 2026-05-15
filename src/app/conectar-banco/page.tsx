"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import {
  Card,
  CardHeader,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { CheckCircle2 } from "lucide-react";
import { ConnectAccount } from "@/components/connect-account";
import { useConsents } from "@/hooks/use-consents";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ConsentStatus } from "@prisma/client";

const LIST_ITEMS = [
  "Acesso seguro e criptografado aos seus dados bancários",
  "Visualização unificada de todas as suas contas em um só lugar",
  "Análise inteligente dos seus gastos e receitas com Inteligência Artificial",
  "Recomendações personalizadas para melhorar sua saúde financeira",
];

function ConnectBankPage() {
  const router = useRouter();
  const { syncConsents, consents } = useConsents();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();

  useEffect(() => {
    syncConsents();
  }, [syncConsents]);

  useEffect(() => {
    // Redirect to home page if existing authorized consents are found
    if (
      consents?.length > 0 &&
      consents.find(consent => consent.status === ConsentStatus.AUTHORISED)
    ) {
      router.push("/");
    }
  }, [consents, router]);

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader
          titleText="Conectar banco"
          backButtonFunction={safeBack}
        />
      )}
      <div className="space-y-6">
        {!isMobileApp && (
          <>
            <h1 className="text-3xl font-bold">Conectar Banco</h1>
            <p className="text-muted-foreground">
              Conecte sua conta bancária via Open Finance
            </p>
          </>
        )}

        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">
              Por que conectar seu banco?
            </h2>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2 text-muted-foreground">
              {LIST_ITEMS.map(item => (
                <li className="flex items-center gap-2" key={item}>
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Sua privacidade é nossa prioridade. Utilizamos apenas dados
              necessários e você tem controle total sobre as informações
              compartilhadas.
            </p>
            <ConnectAccount className="w-full sm:w-auto" />
          </CardFooter>
        </Card>
      </div>
    </Layout>
  );
}

export default withAuth(ConnectBankPage);
