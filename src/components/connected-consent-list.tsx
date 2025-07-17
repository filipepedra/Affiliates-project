"use client";

import Link from "next/link";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PlusCircle, RefreshCw, Trash2 } from "lucide-react";
import { useConsents } from "@/hooks/use-consents";
import { BankLogo } from "@/components/bank-logo";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Spinner } from "./ui/spinner";
import { useCurrentUser } from "@/hooks/use-current-user";
import { ConsentStatus } from "@/components/consent-status";
import { ConsentStatus as PrismaConsentStatus } from "@prisma/client";
import { SerializedConsent } from "@/lib/serializers";
import { Separator } from "@radix-ui/react-dropdown-menu";

const ConsentItemList = ({
  consent,
  isRevokingConsent,
  revokeConsent,
}: {
  consent: SerializedConsent;
  isRevokingConsent: boolean;
  revokeConsent: (consentId: string) => void;
}) => {
  const formatLastUpdated = (date: Date | null) => {
    if (!date) return "Nunca";
    return format(date, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
  };

  return (
    <div key={consent.id} className="rounded-lg border p-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BankLogo
              logo={consent?.organization?.logo ?? undefined}
              name={consent?.organization?.name ?? ""}
              size="lg"
            />
            <p className="font-medium max-w-[160px] md:max-w-full truncate">
              {consent.organization.name ?? "Desconhecido"}
            </p>
          </div>
          <ConsentStatus status={consent.status} />
        </div>
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Última atualização:
            <br />
            {formatLastUpdated(consent.statusUpdatedAt)}
          </p>
          <AlertDialog>
            {consent.status === PrismaConsentStatus.AUTHORISED && (
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  disabled={isRevokingConsent}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                  <span className="sr-only">Revogar</span>
                </Button>
              </AlertDialogTrigger>
            )}
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Revogar consentimento</AlertDialogTitle>
                <AlertDialogDescription>
                  Tem certeza que deseja revogar o consentimento para{" "}
                  {consent.organization.name}? Você perderá acesso aos dados
                  deste banco.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isRevokingConsent}>
                  Cancelar
                </AlertDialogCancel>
                <AlertDialogAction
                  disabled={isRevokingConsent}
                  onClick={() => revokeConsent(consent.id)}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  Revogar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </div>
  );
};

export function ConnectedConsentList() {
  const { user } = useCurrentUser();
  const {
    approvedConsents,
    restConsents,
    consents,
    syncConsents,
    isSyncingConsents,
    isLoadingConsents,
    revokeConsent,
    isRevokingConsent,
  } = useConsents();

  const handleRefreshConsent = async () => {
    if (!user) {
      throw new Error("User not found");
    }

    syncConsents(user.cpfNumbers);
  };

  return (
    <Card>
      <CardHeader className="flex items-start justify-between">
        <div className="flex flex-row items-start justify-between w-full">
          <CardTitle className="text-lg font-light">
            Conexões bancárias
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            className="gap-2"
            disabled={isSyncingConsents}
            onClick={handleRefreshConsent}
          >
            <RefreshCw
              className={`h-4 w-4 ${isSyncingConsents ? "animate-spin" : ""}`}
            />
            <span className="sr-only">Atualizar conexões</span>
          </Button>
        </div>
        <CardDescription className="text-pretty">
          Gerencie suas conexões bancárias via Open Finance
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {isLoadingConsents ? (
            <div className="flex items-center justify-center rounded-lg border border-dashed p-8 text-center">
              <Spinner className="h-10 w-10 animate-spin" />
            </div>
          ) : consents.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <h3 className="mb-2 text-lg font-medium">
                Nenhuma conexão encontrada
              </h3>
              <p className="mb-4 text-sm text-muted-foreground">
                Conecte seu primeiro banco para começar a gerenciar suas
                finanças.
              </p>
              <Button asChild>
                <Link href="/conectar-banco">
                  <PlusCircle className="mr-2 h-4 w-4" />
                  Conectar banco
                </Link>
              </Button>
            </div>
          ) : (
            <>
              {approvedConsents && approvedConsents.length > 0 && (
                <>
                  <h3 className="text-lg font-medium">Conectados</h3>
                  {approvedConsents?.map((consent) => (
                    <ConsentItemList
                      key={consent.id}
                      consent={consent}
                      isRevokingConsent={isRevokingConsent}
                      revokeConsent={revokeConsent}
                    />
                  ))}
                </>
              )}
              {restConsents && restConsents.length > 0 && (
                <>
                  {approvedConsents && approvedConsents.length > 0 && (
                    <>
                      <Separator />
                      <h3 className="text-lg font-medium">Outros</h3>
                    </>
                  )}
                  {restConsents?.map((consent) => (
                    <ConsentItemList
                      key={consent.id}
                      consent={consent}
                      isRevokingConsent={isRevokingConsent}
                      revokeConsent={revokeConsent}
                    />
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
