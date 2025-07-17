"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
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
import { useCurrentUser } from "@/hooks/use-current-user";
import { useRouter } from "next/navigation";
import { ConsentStatus } from "@prisma/client";

function ConnectBankPage() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const { syncConsents, consents } = useConsents();

  useEffect(() => {
    // Sync consents
    if (user?.cpfNumbers) {
      syncConsents(user.cpfNumbers);
    }
  }, [user?.cpfNumbers, syncConsents]);

  useEffect(() => {
    // Redirect to home page if existing authorized consents are found
    if (
      consents?.length > 0 &&
      consents.find((consent) => consent.status === ConsentStatus.AUTHORISED)
    ) {
      router.push("/");
    }
  }, [consents, router]);

  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Conectar Banco</h1>
        <p className="text-muted-foreground">
          Conecte sua conta bancária via Open Finance
        </p>

        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">
              Por que conectar seu banco?
            </h2>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Acesso seguro e criptografado aos seus dados bancários
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Visualização unificada de todas as suas contas em um só lugar
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Análise inteligente dos seus gastos e receitas
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Recomendações personalizadas para melhorar sua saúde financeira
              </li>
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
    </DashboardShell>
  );
}

export default withAuth(ConnectBankPage);
