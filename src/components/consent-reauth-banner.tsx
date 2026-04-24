"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { SerializedConsent } from "@/lib/serializers";

type ConsentReauthBannerProps = {
  consents: SerializedConsent[];
};

const formatConsentList = (consents: SerializedConsent[]) => {
  const names = Array.from(
    new Set(
      consents.map(
        consent => consent.organization.name?.trim() ?? "Instituição"
      )
    )
  );

  if (names.length === 1) {
    return { label: names[0], names };
  }

  if (names.length === 2) {
    return { label: `${names[0]} e ${names[1]}`, names };
  }

  const [first, second, ...rest] = names;
  return { label: `${first}, ${second} e mais ${rest.length}`, names };
};

export function ConsentReauthorizationBanner({
  consents,
}: ConsentReauthBannerProps) {
  if (!consents.length) {
    return null;
  }

  const { label, names } = formatConsentList(consents);
  const descriptionIntro =
    names.length === 1
      ? `O ${label} encerrou sua conexão.`
      : `Os ${label} encerraram suas conexões.`;

  return (
    <Alert className="mb-6 rounded-[24px] border-border bg-muted/40 p-8">
      <div className="flex flex-col gap-6">
        <div className="space-y-2">
          <AlertTitle className="text-lg font-semibold">
            Conexão encerrada pelo banco
          </AlertTitle>
          <AlertDescription className="text-base leading-relaxed text-muted-foreground">
            {descriptionIntro} Para voltar a utilizá-lo no Teller, você precisa
            fazer a conexão novamente.
          </AlertDescription>
        </div>
        <Button asChild className="w-fit shrink-0">
          <Link href="/nova-conexao">Reconectar</Link>
        </Button>
      </div>
    </Alert>
  );
}
