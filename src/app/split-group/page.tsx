"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { useGroups } from "@/hooks/use-groups";
import { CheckCircle, Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { getGroupIcon } from "@/lib/expense-splitting/group-icons";
import { EmptyState } from "@/components/empty-state";
import { TitleHeader } from "@/components/title-header";
import { BoxButton } from "@/components/box-button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
} from "@/components/ui/drawer";

function GroupsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { groups, isLoading } = useGroups();
  const showLeaveSuccess = searchParams.get("leaveSuccess") === "1";

  return (
    <Layout>
      <div className="flex items-center justify-between pb-9">
        <div>
          <TitleHeader
            titleText="Dividir gastos"
            backButtonFunction={() => router.push("/")}
          />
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
          icon={<Users className="h-6 w-6 text-muted-foreground" />}
          titleText="Nenhum grupo por aqui"
          bodyText="Assim que você entrar em um grupo, ele aparecerá aqui para você dividir transacões com seus membros."
        />
      )}

      {!isLoading && groups.length > 0 && (
        <div className="grid gap-4">
          {groups.map(group => {
            const Icon = getGroupIcon(group.icon);
            const memberCount = group.members?.length ?? 0;
            return (
              <Link key={group.id} href={`/split-group/${group.id}/items`}>
                <BoxButton
                  icon={<Icon className="h-6 w-6 text-muted-foreground" />}
                  titleText={group.name}
                  secondaryText={`${memberCount} ${
                    memberCount === 1 ? "membro" : "membros"
                  }`}
                />
              </Link>
            );
          })}
        </div>
      )}

      <Drawer
        open={showLeaveSuccess}
        onOpenChange={open => {
          if (!open) {
            router.replace("/split-group");
          }
        }}
      >
        <DrawerContent className="max-h-[90vh] overflow-hidden px-0 md:px-0 lg:px-0 after:hidden [&>div:first-child]:shrink-0">
          <div className="flex max-h-[90vh] flex-col">
            <DrawerDescription className="sr-only">
              Você saiu do grupo com sucesso.
            </DrawerDescription>
            <div className="flex-1 px-6 pt-6 pb-8 md:px-[10%] lg:px-[30%]">
              <div className="px-0 pt-6 pb-8">
                <EmptyState
                  icon={
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted/70">
                      <CheckCircle className="h-6 w-6 text-emerald-600" />
                    </div>
                  }
                  titleText="Saída concluída"
                  bodyText="Você saiu do grupo com sucesso."
                />
              </div>
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </Layout>
  );
}

export default withAuth(GroupsPage);
