"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { usePostHog } from "posthog-js/react";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription } from "@/components/ui/drawer";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft } from "lucide-react";
import { useGroup } from "@/hooks/use-group";
import { useTransactionSplits } from "@/hooks/use-transaction-splits";
import { useEligibleUnifiedTransactions } from "@/hooks/use-eligible-unified-transactions";
import { useCreateTransactionSplit } from "@/hooks/use-create-transaction-split";
import { useDeleteTransactionSplit } from "@/hooks/use-delete-transaction-split";
import { formatCurrency } from "@/lib/utils";
import { formatBrazilDate } from "@/lib/date-utils";
import { useToast } from "@/hooks/use-toast";
import {
  EXPENSE_SPLITTING_EVENTS,
  EXPENSE_SPLITTING_PROPERTIES,
} from "@/lib/analytics/expense-splitting-events";
import { trackEvent } from "@/lib/analytics";

type ErrorKind = "validation" | "conflict" | "unknown";

function classifyErrorKind(message: string): ErrorKind {
  const normalized = message.toLowerCase();
  if (normalized.includes("já existe") || normalized.includes("existe")) {
    return "conflict";
  }
  if (
    normalized.includes("não encontrado") ||
    normalized.includes("sem permissão") ||
    normalized.includes("precisa") ||
    normalized.includes("inválido") ||
    normalized.includes("obrigatório")
  ) {
    return "validation";
  }
  return "unknown";
}

function GroupExpensesPage() {
  const params = useParams();
  const groupId = Array.isArray(params?.groupId)
    ? params.groupId[0]
    : params?.groupId;
  const posthog = usePostHog();
  const { toast } = useToast();

  const { group, isLoading: isLoadingGroup } = useGroup(groupId);
  const { splits, isLoading: isLoadingSplits } = useTransactionSplits(groupId);
  const { transactions, isLoading: isLoadingEligible } =
    useEligibleUnifiedTransactions(30);
  const { createSplit, isLoading: isCreating } = useCreateTransactionSplit();
  const { deleteSplit, isLoading: isDeleting } = useDeleteTransactionSplit();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerStep, setDrawerStep] = useState<"list" | "success">("list");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const activeMembers = useMemo(
    () => group?.members?.filter(member => member.status === "ACTIVE") ?? [],
    [group]
  );
  const hasCoupleMembers = activeMembers.length === 2;

  const splitTransactionIds = useMemo(
    () => new Set(splits.map(split => split.unifiedTransactionId)),
    [splits]
  );

  const eligibleTransactions = useMemo(
    () => transactions.filter(tx => !splitTransactionIds.has(tx.id)),
    [transactions, splitTransactionIds]
  );

  useEffect(() => {
    if (drawerOpen) {
      trackEvent(EXPENSE_SPLITTING_EVENTS.drawerOpened, {
        [EXPENSE_SPLITTING_PROPERTIES.groupMemberCount]: activeMembers.length,
        [EXPENSE_SPLITTING_PROPERTIES.hasExistingSplits]: splits.length > 0,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.drawerOpened, {
        [EXPENSE_SPLITTING_PROPERTIES.groupMemberCount]: activeMembers.length,
        [EXPENSE_SPLITTING_PROPERTIES.hasExistingSplits]: splits.length > 0,
      });
    }
  }, [drawerOpen, activeMembers.length, splits.length, posthog]);

  useEffect(() => {
    if (!drawerOpen) {
      setSelectedIds(new Set());
      setDrawerStep("list");
    }
  }, [drawerOpen]);

  const toggleSelection = (transactionId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(transactionId)) {
        next.delete(transactionId);
      } else {
        next.add(transactionId);
      }
      return next;
    });
  };

  const handleSplitSelected = async () => {
    if (!groupId) {
      return;
    }
    if (!hasCoupleMembers) {
      toast({
        title: "Grupo inválido",
        description: "Para dividir 50/50, o grupo precisa ter 2 membros ativos.",
        variant: "destructive",
      });
      return;
    }

    const selected = Array.from(selectedIds);
    if (selected.length === 0) {
      return;
    }

    trackEvent(EXPENSE_SPLITTING_EVENTS.createStarted, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selected.length,
    });
    posthog?.capture(EXPENSE_SPLITTING_EVENTS.createStarted, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selected.length,
    });

    for (const unifiedTransactionId of selected) {
      try {
        await createSplit({
          unifiedTransactionId,
          groupId,
          participants: [
            { userId: activeMembers[0].userId, shareBps: 5000 },
            { userId: activeMembers[1].userId, shareBps: 5000 },
          ],
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Erro desconhecido";
        const errorKind = classifyErrorKind(message);

        trackEvent(EXPENSE_SPLITTING_EVENTS.createFailed, {
          [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selected.length,
          [EXPENSE_SPLITTING_PROPERTIES.errorKind]: errorKind,
        });
        posthog?.capture(EXPENSE_SPLITTING_EVENTS.createFailed, {
          [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selected.length,
          [EXPENSE_SPLITTING_PROPERTIES.errorKind]: errorKind,
        });

        if (errorKind === "unknown") {
          Sentry.captureException(error, {
            tags: { action: "create_split" },
            extra: { selected_count: selected.length },
          });
        }

        toast({
          title: "Não foi possível dividir",
          description: message,
          variant: "destructive",
        });
        return;
      }
    }

    trackEvent(EXPENSE_SPLITTING_EVENTS.createSuccess, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selected.length,
    });
    posthog?.capture(EXPENSE_SPLITTING_EVENTS.createSuccess, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selected.length,
    });

    setSelectedIds(new Set());
    setDrawerStep("success");
  };

  const handleUndoSplit = async (splitId: string) => {
    try {
      trackEvent(EXPENSE_SPLITTING_EVENTS.voidConfirmed, {
        [EXPENSE_SPLITTING_PROPERTIES.hadConfirmation]: true,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.voidConfirmed, {
        [EXPENSE_SPLITTING_PROPERTIES.hadConfirmation]: true,
      });

      await deleteSplit(splitId);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro desconhecido";
      const errorKind = classifyErrorKind(message);
      if (errorKind === "unknown") {
        Sentry.captureException(error, {
          tags: { action: "void_split" },
        });
      }
      toast({
        title: "Não foi possível desfazer",
        description: message,
        variant: "destructive",
      });
    }
  };

  return (
    <Layout>
      <div className="flex items-center justify-between pb-6">
        <div>
          <div className="mt-2 flex items-center gap-3">
            <Link
              href="/grupos"
              className="group inline-flex h-8 w-8 items-center justify-center rounded-full border border-muted-foreground/40 bg-white shadow-sm transition hover:border-muted-foreground/80"
              aria-label="Voltar para grupos"
            >
              <ArrowLeft
                size={24}
                className="text-black transition group-hover:text-primary"
                aria-hidden
              />
            </Link>
            <h1 className="text-2xl font-semibold">
              {group?.name || "Gastos do grupo"}
            </h1>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {activeMembers.map(member => (
              <Badge key={member.id} variant="secondary">
                {member.user?.name || member.user?.email || "Membro"}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      {!hasCoupleMembers && !isLoadingGroup && (
        <div className="mb-6">
          <div className="px-6 py-6 text-sm text-muted-foreground">
            Para dividir 50/50, este grupo precisa ter exatamente 2 membros
            ativos.
          </div>
        </div>
      )}

      {(isLoadingGroup || isLoadingSplits) && (
        <div className="grid gap-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <Card key={`split-skeleton-${index}`}>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-3 w-24" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!isLoadingSplits && splits.length === 0 && (
        <div>
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <span className="text-2xl">🧾</span>
            </div>
            <h2 className="text-lg font-semibold">Nenhum gasto dividido</h2>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              Adicione gastos do casal para começar a acompanhar as divisões
              feitas nos últimos 30 dias.
            </p>
            <div className="mt-4 flex justify-center">
              <Button
                onClick={() => setDrawerOpen(true)}
                disabled={!hasCoupleMembers}
              >
                Adicionar gastos
              </Button>
            </div>
          </div>
        </div>
      )}

      {!isLoadingSplits && splits.length > 0 && (
        <div className="grid gap-4">
          {splits.map(split => {
            const amount =
              split.unifiedTransaction.brazilianAmount ??
              split.unifiedTransaction.amount;
            const date = new Date(split.unifiedTransaction.transactionDateTime);
            return (
              <Card key={split.id}>
                <CardContent className="py-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-base font-semibold">
                        {split.unifiedTransaction.transactionName}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatBrazilDate(date, "dd 'de' MMM, HH:mm")}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-semibold">
                        {formatCurrency(amount)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Total dividido
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {split.participants.map(participant => (
                      <div
                        key={participant.id}
                        className="rounded-lg border px-3 py-2 text-sm"
                      >
                        <p className="font-medium">
                          {participant.user?.name ||
                            participant.user?.email ||
                            "Membro"}
                        </p>
                        <p className="text-muted-foreground">
                          {formatCurrency(participant.shareAmountCents / 100)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" disabled={isDeleting}>
                        Desfazer
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Desfazer divisão?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Essa ação remove a divisão deste gasto para o grupo.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => handleUndoSplit(split.id)}
                        >
                          Desfazer
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent className="max-h-[90vh]">
          {drawerStep === "success" ? (
            <div className="px-6 py-12 text-center">
              <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
                <span className="text-2xl">✅</span>
              </div>
              <h2 className="text-xl font-semibold">Gastos divididos</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                As transações selecionadas foram divididas com sucesso no grupo.
              </p>
            </div>
          ) : (
            <>
              <DrawerHeader className="pt-8">
                <DrawerTitle>Adicionar gastos</DrawerTitle>
                <DrawerDescription>
                  Selecione os gastos dos últimos 30 dias para dividir 50/50.
                </DrawerDescription>
              </DrawerHeader>
              <div className="px-6 pb-4">
                {isLoadingEligible && (
                  <div className="space-y-3">
                    {Array.from({ length: 4 }).map((_, index) => (
                      <div
                        key={`eligible-skeleton-${index}`}
                        className="flex items-center gap-3"
                      >
                        <Skeleton className="h-4 w-4 rounded" />
                        <Skeleton className="h-4 w-48" />
                      </div>
                    ))}
                  </div>
                )}
                {!isLoadingEligible && eligibleTransactions.length === 0 && (
                  <div className="rounded-lg p-6 text-center text-sm text-muted-foreground">
                    Nenhuma transação elegível nos últimos 30 dias.
                  </div>
                )}
                {!isLoadingEligible && eligibleTransactions.length > 0 && (
                  <div className="space-y-3">
                    {eligibleTransactions.map(transaction => {
                      const date = new Date(transaction.dateTime);
                      const amount = formatCurrency(transaction.amount);
                      const isSelected = selectedIds.has(transaction.id);
                      return (
                        <div
                          key={transaction.id}
                          role="button"
                          tabIndex={0}
                          className="flex w-full cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-left transition hover:bg-muted/40"
                          onClick={() => toggleSelection(transaction.id)}
                          onKeyDown={event => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              toggleSelection(transaction.id);
                            }
                          }}
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() =>
                              toggleSelection(transaction.id)
                            }
                            onClick={event => event.stopPropagation()}
                          />
                          <div className="flex-1">
                            <p className="text-sm font-medium">
                              {transaction.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatBrazilDate(date, "dd 'de' MMM, HH:mm")}
                            </p>
                          </div>
                          <span className="text-sm font-semibold">
                            {amount}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="px-6 pb-8">
                <Button
                  className="w-full"
                  onClick={handleSplitSelected}
                  disabled={
                    isCreating || selectedIds.size === 0 || !hasCoupleMembers
                  }
                >
                  {isCreating ? "Dividindo..." : "Dividir selecionados"}
                </Button>
              </div>
            </>
          )}
        </DrawerContent>
      </Drawer>
    </Layout>
  );
}

export default withAuth(GroupExpensesPage);
