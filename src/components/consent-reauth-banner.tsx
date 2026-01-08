"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
    <Card className="mb-6 border-0 bg-destructive/10 shadow-none">
      <CardHeader className="space-y-0">
        <CardTitle className="font-semibold text-lg mb-3">
          Conexão encerrada pelo banco
        </CardTitle>
        <CardDescription className="text-sm leading-relaxed">
          {descriptionIntro} Para voltar a utilizá-lo no Teller, você precisa
          fazer a conexão novamente.
        </CardDescription>
      </CardHeader>
      <CardFooter className="pt-0">
        <Button asChild variant="outline">
          <Link href="/nova-conexao">Reconectar</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
