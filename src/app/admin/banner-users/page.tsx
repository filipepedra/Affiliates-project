"use client";

import { Layout } from "@/components/layout";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminBannerUsers } from "@/hooks/use-admin-banner-users";

const formatDateTime = (value: string) => {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
};

export default function AdminBannerUsersPage() {
  const { records, isLoading, error } = useAdminBannerUsers();

  return (
    <Layout showTellerButton={false}>
      <div className="space-y-6">
        <div className="space-y-4 text-sm leading-relaxed text-muted-foreground max-w-3xl">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            🚩 Monitorar consentimentos
          </h1>
          <p>
            Esta tela lista os usuários que atualmente veem o banner de
            reconectar consentimento na home. Os dados refletem o mesmo critério
            usado na página pública.
          </p>
          <div className="rounded-2xl bg-muted p-4 text-xs leading-relaxed">
            Critério: consideramos um consentimento com problema sempre que o
            status declarado no banco está como <strong>REJECTED</strong> e
            todas as conexões daquele grupo (mesma instituição/brand/client)
            estão rejeitadas.
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-4">
            {[...Array(3)].map((_, index) => (
              <Skeleton key={index} className="h-32 min-h-[128px]" />
            ))}
          </div>
        ) : error ? (
          <Card className="border-destructive">
            <CardHeader>
              <CardTitle className="text-lg">Erro ao carregar dados</CardTitle>
              <CardDescription>
                Houve um problema ao buscar os usuários com o banner ativo.
                Tente recarregar a página mais tarde.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : records.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Nenhum banner ativo</CardTitle>
              <CardDescription>
                Hoje não há usuários com o banner de consentimento encerrado
                aparecendo na home. A lista será atualizada automaticamente
                conforme novos rejeitados forem detectados.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <div className="space-y-4">
            {records.map(record => (
              <Card key={record.userId} className="border">
                <CardHeader className="pb-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between gap-4">
                      <CardTitle className="text-base break-words">
                        {record.email}
                        {record.name ? ` — ${record.name}` : ""}
                      </CardTitle>
                      <span className="text-xs text-muted-foreground">
                        Última rejeição: {formatDateTime(record.lastRejectedAt)}
                      </span>
                    </div>
                    <CardDescription className="text-sm">
                      Rejeições totais:{" "}
                      <strong className="text-foreground">
                        {record.totalRejectedConsents}
                      </strong>{" "}
                      • Instituições afetadas:{" "}
                      <strong className="text-foreground">
                        {record.consentGroups.length}
                      </strong>
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="pt-0 space-y-3 text-sm text-muted-foreground">
                  {record.consentGroups.map(group => (
                    <div
                      key={group.institutionLabel}
                      className="space-y-2 rounded-lg border border-border p-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-foreground">
                          {group.institutionLabel}
                        </p>
                        <span className="text-xs text-muted-foreground">
                          {formatDateTime(group.lastRejectedAt)}
                        </span>
                      </div>
                      <div className="text-xs">
                        Nomes registrados:{" "}
                        <strong className="text-foreground">
                          {group.institutionNames.join(", ")}
                        </strong>
                      </div>
                      <div className="flex flex-wrap gap-4 text-xs uppercase tracking-wide text-muted-foreground">
                        <span>
                          Rejeições:{" "}
                          <strong className="text-foreground">
                            {group.rejectedConsentsCount}
                          </strong>
                        </span>
                        <span>
                          Tipos de conta:{" "}
                          <strong className="text-foreground">
                            {group.accountTypes.length > 0
                              ? group.accountTypes.join(", ")
                              : "Não identificado"}
                          </strong>
                        </span>
                      </div>
                      {group.consentIds.length > 0 && (
                        <div className="text-xs">
                          Consents:{" "}
                          <strong className="text-foreground">
                            {group.consentIds.join(", ")}
                          </strong>
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
