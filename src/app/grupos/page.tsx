"use client";

import Link from "next/link";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { useGroups } from "@/hooks/use-groups";
import { Card, CardContent } from "@/components/ui/card";
import { ChevronRight, Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { getGroupIcon } from "@/lib/expense-splitting/group-icons";
import { EmptyState } from "@/components/empty-state";
import { TitleHeader } from "@/components/title-header";

function GroupsPage() {
  const { groups, isLoading } = useGroups();

  return (
    <Layout>
      <div className="flex items-center justify-between pb-6">
        <div>
          <TitleHeader titleText="Grupos" />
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
        <EmptyState
          iconName={<Users className="h-6 w-6 text-muted-foreground" />}
          titleText="Nenhum grupo por aqui"
          bodyText="Assim que um grupo for criado, ele aparecerá aqui para você dividir gastos com seu par."
        />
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
                  <ChevronRight
                    className="h-7 w-7 text-black"
                    aria-label="Ver gastos"
                  />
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
