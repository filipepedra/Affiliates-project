"use client";

import Link from "next/link";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { useGroups } from "@/hooks/use-groups";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getGroupIcon } from "@/lib/expense-splitting/group-icons";

function GroupsPage() {
  const { groups, isLoading } = useGroups();

  return (
    <Layout>
      <div className="flex items-center justify-between pb-6">
        <div>
          <h1 className="text-2xl font-semibold">Grupos</h1>
          <p className="text-sm text-muted-foreground">
            Veja os grupos em que você participa
          </p>
        </div>
      </div>

      {isLoading && (
        <div className="grid gap-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <Card key={`group-skeleton-${index}`}>
              <CardContent className="flex items-center gap-4 py-6">
                <Skeleton className="h-12 w-12 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!isLoading && groups.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <span className="text-2xl">👥</span>
            </div>
            <h2 className="text-lg font-semibold">Nenhum grupo por aqui</h2>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              Assim que um grupo for criado, ele aparecerá aqui para você dividir
              gastos com seu par.
            </p>
          </CardContent>
        </Card>
      )}

      {!isLoading && groups.length > 0 && (
        <div className="grid gap-4">
          {groups.map(group => {
            const Icon = getGroupIcon(group.icon);
            const memberCount = group.members?.length ?? 0;
            return (
              <Link key={group.id} href={`/grupos/${group.id}/gastos`}>
                <Card className="transition hover:shadow-md">
                  <CardContent className="flex items-center gap-4 py-6">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                      <Icon className="h-6 w-6 text-muted-foreground" />
                    </div>
                  <div className="flex-1">
                    <p className="text-base font-semibold">{group.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {memberCount}{" "}
                      {memberCount === 1 ? "membro" : "membros"}
                    </p>
                  </div>
                  <span className="text-sm font-medium text-primary">
                    Ver gastos
                  </span>
                </CardContent>
              </Card>
            </Link>
          );
        })}
        </div>
      )}
    </Layout>
  );
}

export default withAuth(GroupsPage);
