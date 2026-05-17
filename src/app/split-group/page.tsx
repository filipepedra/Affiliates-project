"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { useGroups } from "@/hooks/use-groups";
import { CheckCircle, Users } from "@phosphor-icons/react";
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
      <div className="pb-9">
        <div className="w-full">
          <TitleHeader
            titleText="Dividir gastos"
            backButtonFunction={() => router.push("/")}
          />
        </div>
      </div>

      {isLoading && (
        <div className="grid gap-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Card
              key={`group-skeleton-${index}`}
              className="shadow-teller-minimal"
            >
              <CardContent className="flex items-center gap-4 py-3 pl-4 pr-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-6 w-6 shrink-0 rounded-full" />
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
        <div className="grid gap-3">
          {groups.map(group => {
            const Icon = getGroupIcon(group.icon);
            const memberCount = group.members?.length ?? 0;
            return (
              <BoxButton
                key={group.id}
                href={`/split-group/${group.id}/items`}
                icon={<Icon className="h-6 w-6 text-muted-foreground" />}
                titleText={group.name}
                secondaryText={`${memberCount} ${
                  memberCount === 1 ? "membro" : "membros"
                }`}
              />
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
            <div className="flex-1 px-6 pt-6 md:px-[10%] lg:px-[30%]">
              <div className="px-0 pt-6">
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
