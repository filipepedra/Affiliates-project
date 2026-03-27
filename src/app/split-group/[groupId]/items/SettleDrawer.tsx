import {
  type ComponentType,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CheckCircle, Copy, Receipt } from "lucide-react";
import { PixLogo, Receipt as ReceiptPhosphor } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BoxButton } from "@/components/box-button";
import { EmptyState } from "@/components/empty-state";
import { TransactionTypeToggle } from "@/components/finances/TransactionTypeToggle";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { formatBrazilDate } from "@/lib/date-utils";
import { formatCurrency } from "@/lib/utils";

export type SettleStep =
  | "hub"
  | "pay.selectMember"
  | "pay.pix"
  | "register.syncing"
  | "register.list"
  | "register.selectMember"
  | "register.confirmHistorical"
  | "register.success";

type SettleMemberUser = {
  name?: string | null;
  email?: string | null;
  imageUrl?: string | null;
};

type SettleMemberOption = {
  id: string;
  userId: string;
  user?: SettleMemberUser | null;
};

type EligibleSettlementTransaction = {
  id: string;
  name: string;
  dateTime: string;
  amount: number;
};

type CheckpointTimelineEntry = {
  checkpointAt: string;
  previousCheckpointAt: string | null;
};

type SettlementCheckpointSegment = CheckpointTimelineEntry & {
  transactions: EligibleSettlementTransaction[];
};

type IdentityRowRenderProps = {
  name: string;
  imageUrl?: string | null;
  value: string;
  isSelected: boolean;
  onClick: () => void;
};

type SelectableRowRenderProps = {
  title: string;
  subtitle: string;
  amountLabel: string;
  isSelected: boolean;
  onToggle: () => void;
};

type SettleDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settleStep: SettleStep;
  setSettleStep: (step: SettleStep) => void;
  onBack: () => void;
  onOpenRegisterSettlementFlow: () => void;
  onProceedToRegisterMemberSelection: () => void;
  onConfirmRegisterMemberSelection: () => void;
  onConfirmHistoricalSettlement: () => void;
  onCopyPixCode: () => void;
  settleMemberOptions: SettleMemberOption[];
  selectedPayMemberId: string | null;
  setSelectedPayMemberId: Dispatch<SetStateAction<string | null>>;
  selectedPayMemberDisplayName: string;
  youOweAmountByUserId: Map<string, number>;
  pixKeyType: "cpf" | "email";
  setPixKeyType: (keyType: "cpf" | "email") => void;
  pixCopyField: string;
  setPixCopyField: (value: string) => void;
  pixCopyJustConfirmed: boolean;
  isGeneratingSplitGroupPixCode: boolean;
  eligibleSettlementLoading: boolean;
  eligibleSettlementTransactions: EligibleSettlementTransaction[];
  checkpoints: CheckpointTimelineEntry[];
  selectedSettlementTxIds: Set<string>;
  setSelectedSettlementTxIds: Dispatch<SetStateAction<Set<string>>>;
  selectedRegisterMemberId: string | null;
  setSelectedRegisterMemberId: Dispatch<SetStateAction<string | null>>;
  isCreatingSettlement: boolean;
  registerBatchSummary: { successCount: number; failureCount: number } | null;
  successIcon: ReactNode;
  IdentityValueRowComponent: ComponentType<IdentityRowRenderProps>;
  SelectableTransactionRowComponent: ComponentType<SelectableRowRenderProps>;
  getDisplayName: (user: SettleMemberUser | null | undefined) => string;
};

export function SettleDrawer({
  open,
  onOpenChange,
  settleStep,
  setSettleStep,
  onBack,
  onOpenRegisterSettlementFlow,
  onProceedToRegisterMemberSelection,
  onConfirmRegisterMemberSelection,
  onConfirmHistoricalSettlement,
  onCopyPixCode,
  settleMemberOptions,
  selectedPayMemberId,
  setSelectedPayMemberId,
  selectedPayMemberDisplayName,
  youOweAmountByUserId,
  pixKeyType,
  setPixKeyType,
  pixCopyField,
  setPixCopyField,
  pixCopyJustConfirmed,
  isGeneratingSplitGroupPixCode,
  eligibleSettlementLoading,
  eligibleSettlementTransactions,
  checkpoints,
  selectedSettlementTxIds,
  setSelectedSettlementTxIds,
  selectedRegisterMemberId,
  setSelectedRegisterMemberId,
  isCreatingSettlement,
  registerBatchSummary,
  successIcon,
  IdentityValueRowComponent,
  SelectableTransactionRowComponent,
  getDisplayName,
}: SettleDrawerProps) {
  const prefersReducedMotion = useReducedMotion();
  const [visibleCheckpointCount, setVisibleCheckpointCount] = useState(1);
  const [expandedCheckpointIds, setExpandedCheckpointIds] = useState<
    Set<string>
  >(new Set());
  const [revealingCheckpointIds, setRevealingCheckpointIds] = useState<
    Set<string>
  >(new Set());
  const revealTimeoutsRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const { currentWindowTransactions, checkpointSegments } = useMemo(() => {
    if (checkpoints.length === 0) {
      return {
        currentWindowTransactions: eligibleSettlementTransactions,
        checkpointSegments: [] as SettlementCheckpointSegment[],
      };
    }

    const latestCheckpointDate = new Date(checkpoints[0].checkpointAt);
    const currentWindowTransactions = eligibleSettlementTransactions
      .filter(
        transaction => new Date(transaction.dateTime) > latestCheckpointDate
      )
      .sort(
        (left, right) =>
          new Date(right.dateTime).getTime() - new Date(left.dateTime).getTime()
      );

    const checkpointSegments = checkpoints.map(checkpoint => {
      const checkpointDate = new Date(checkpoint.checkpointAt);
      const previousCheckpointDate = checkpoint.previousCheckpointAt
        ? new Date(checkpoint.previousCheckpointAt)
        : null;

      const transactions = eligibleSettlementTransactions
        .filter(transaction => {
          const transactionDate = new Date(transaction.dateTime);
          if (transactionDate > checkpointDate) {
            return false;
          }
          if (
            previousCheckpointDate &&
            transactionDate <= previousCheckpointDate
          ) {
            return false;
          }
          return true;
        })
        .sort(
          (left, right) =>
            new Date(right.dateTime).getTime() -
            new Date(left.dateTime).getTime()
        );

      return {
        ...checkpoint,
        transactions,
      };
    });

    return {
      currentWindowTransactions,
      checkpointSegments,
    };
  }, [checkpoints, eligibleSettlementTransactions]);
  const visibleCheckpointSegments = useMemo(
    () => checkpointSegments.slice(0, visibleCheckpointCount),
    [checkpointSegments, visibleCheckpointCount]
  );

  useEffect(() => {
    if (!open || settleStep !== "register.list") {
      setVisibleCheckpointCount(1);
      setExpandedCheckpointIds(new Set());
      setRevealingCheckpointIds(new Set());
      Object.values(revealTimeoutsRef.current).forEach(timeoutId =>
        clearTimeout(timeoutId)
      );
      revealTimeoutsRef.current = {};
    }
  }, [open, settleStep]);

  useEffect(() => {
    return () => {
      Object.values(revealTimeoutsRef.current).forEach(timeoutId =>
        clearTimeout(timeoutId)
      );
      revealTimeoutsRef.current = {};
    };
  }, []);

  const handleExpandCheckpoint = (
    checkpointAt: string,
    sectionIndex: number
  ) => {
    if (
      expandedCheckpointIds.has(checkpointAt) ||
      revealingCheckpointIds.has(checkpointAt)
    ) {
      return;
    }

    setRevealingCheckpointIds(prev => {
      const next = new Set(prev);
      next.add(checkpointAt);
      return next;
    });

    const previousTimeout = revealTimeoutsRef.current[checkpointAt];
    if (previousTimeout) {
      clearTimeout(previousTimeout);
    }
    revealTimeoutsRef.current[checkpointAt] = setTimeout(() => {
      setRevealingCheckpointIds(prev => {
        if (!prev.has(checkpointAt)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(checkpointAt);
        return next;
      });
      delete revealTimeoutsRef.current[checkpointAt];
    }, 450);

    setExpandedCheckpointIds(prev => {
      if (prev.has(checkpointAt)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(checkpointAt);
      return next;
    });

    setVisibleCheckpointCount(prev => {
      const shouldRevealNext =
        sectionIndex === prev - 1 && prev < checkpointSegments.length;
      return shouldRevealNext ? prev + 1 : prev;
    });
  };

  const isRegisterListEmptyState =
    settleStep === "register.list" &&
    !eligibleSettlementLoading &&
    eligibleSettlementTransactions.length === 0;

  const stickyFooter =
    settleStep === "hub" ||
    settleStep === "register.success" ||
    settleStep === "register.syncing" ||
    isRegisterListEmptyState ? undefined : (
      <div className="flex flex-col gap-2">
        {settleStep === "pay.selectMember" && (
          <Button
            type="button"
            className="w-full"
            onClick={() => setSettleStep("pay.pix")}
            disabled={!selectedPayMemberId}
          >
            Confirmar
          </Button>
        )}

        {settleStep === "pay.pix" && (
          <Button
            type="button"
            className="w-full"
            disabled={isGeneratingSplitGroupPixCode || !pixCopyField.trim()}
            onClick={onCopyPixCode}
          >
            {isGeneratingSplitGroupPixCode ? (
              <>
                <Spinner size="sm" className="text-white" />
                <span className="sr-only">Gerando código Pix...</span>
                Gerando código...
              </>
            ) : (
              <>
                {pixCopyJustConfirmed ? (
                  <>
                    <CheckCircle className="h-4 w-4" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copiar
                  </>
                )}
              </>
            )}
          </Button>
        )}

        {settleStep === "register.list" && (
          <Button
            type="button"
            className="w-full"
            onClick={onProceedToRegisterMemberSelection}
            disabled={
              selectedSettlementTxIds.size === 0 || isCreatingSettlement
            }
          >
            Continuar
          </Button>
        )}

        {settleStep === "register.selectMember" && (
          <Button
            type="button"
            className="w-full"
            onClick={onConfirmRegisterMemberSelection}
            disabled={!selectedRegisterMemberId || isCreatingSettlement}
          >
            Confirmar
          </Button>
        )}

        {settleStep === "register.confirmHistorical" && (
          <Button
            type="button"
            className="w-full"
            onClick={onConfirmHistoricalSettlement}
            disabled={isCreatingSettlement}
          >
            {isCreatingSettlement ? (
              <>
                <Spinner size="sm" className="text-white" />
                <span className="sr-only">Registrando pagamento...</span>
              </>
            ) : (
              "Continuar"
            )}
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={onBack}
        >
          Voltar
        </Button>
      </div>
    );

  const contentTransition = prefersReducedMotion
    ? { duration: 0 }
    : { type: "spring" as const, duration: 0.45, bounce: 0.25 };
  const exitTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.16, ease: "easeOut" as const };

  return (
    <Drawer open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      <DrawerContent
        className="max-h-[90vh] overflow-hidden px-0 md:px-0 lg:px-0 after:hidden [&>div:first-child]:shrink-0"
        stickyFooter={stickyFooter}
        stickyFooterAnimationKey={settleStep}
      >
        <div className="flex max-h-[90vh] min-h-0 flex-col">
          <div className="flex-1 overflow-y-auto px-6 md:px-[10%] lg:px-[30%]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`settle-step-${settleStep}`}
                initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 20 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: contentTransition,
                }}
                exit={{
                  opacity: 0,
                  y: prefersReducedMotion ? 0 : -16,
                  transition: exitTransition,
                }}
              >
                {settleStep === "hub" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>Acertar contas</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-3 pb-10">
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => setSettleStep("pay.selectMember")}
                  >
                    <BoxButton
                      icon={
                        <PixLogo
                          className="h-6 w-6 text-muted-foreground"
                          weight="regular"
                        />
                      }
                      titleText="Fazer pagamento"
                      secondaryText="Pague membro via PIX"
                    />
                  </button>
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={onOpenRegisterSettlementFlow}
                  >
                    <BoxButton
                      icon={
                        <ReceiptPhosphor
                          className="h-6 w-6 text-muted-foreground"
                          weight="regular"
                        />
                      }
                      titleText="Registrar pagamento"
                      secondaryText="Registre pagamento já feito"
                    />
                  </button>
                </div>
              </>
            ) : null}

            {settleStep === "pay.selectMember" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>Fazer pagamento</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-3 pb-6">
                  {settleMemberOptions.map(member => {
                    const isSelected = selectedPayMemberId === member.userId;
                    const amountCents =
                      youOweAmountByUserId.get(member.userId) ?? 0;
                    const displayName = getDisplayName(member.user);
                    return (
                      <IdentityValueRowComponent
                        key={member.id}
                        name={displayName}
                        imageUrl={member.user?.imageUrl}
                        value={formatCurrency(amountCents / 100)}
                        isSelected={isSelected}
                        onClick={() =>
                          setSelectedPayMemberId(current =>
                            current === member.userId ? null : member.userId
                          )
                        }
                      />
                    );
                  })}
                </div>
              </>
            ) : null}

            {settleStep === "pay.pix" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>
                    PIX para {selectedPayMemberDisplayName}
                  </DrawerTitle>
                </DrawerHeader>
                <div className="space-y-4 pb-6">
                  <TransactionTypeToggle
                    value={pixKeyType === "cpf" ? "DEBITO" : "CREDITO"}
                    onChange={value =>
                      setPixKeyType(value === "DEBITO" ? "cpf" : "email")
                    }
                    debitLabel="CPF"
                    creditLabel="E-mail"
                    ariaLabel="Tipo de chave PIX"
                  />
                  <Input
                    aria-label={`PIX Copia e Cola (${pixKeyType === "cpf" ? "CPF" : "E-mail"})`}
                    placeholder="Pix Copia e Cola"
                    value={pixCopyField}
                    onChange={event => setPixCopyField(event.target.value)}
                  />
                </div>
              </>
            ) : null}

            {settleStep === "register.syncing" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>Buscando pagamento</DrawerTitle>
                </DrawerHeader>
                <div className="flex flex-col items-center gap-4 pb-10 text-center">
                  <Spinner />
                  <p className="text-sm text-muted-foreground">
                    Suas transações mais recentes estão sendo sincronizadas.
                    Isso pode levar alguns instantes.
                  </p>
                </div>
              </>
            ) : null}

            {settleStep === "register.list" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>Registrar pagamento</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-3 pb-6">
                  {eligibleSettlementLoading && (
                    <div className="space-y-3">
                      {Array.from({ length: 3 }).map((_, index) => (
                        <div
                          key={`settlement-eligible-${index}`}
                          className="flex min-h-14 items-center gap-5 rounded-xl border bg-white px-6 py-4"
                        >
                          <Skeleton className="h-4 w-4 rounded-full" />
                          <div className="min-w-0 flex-1 space-y-2">
                            <Skeleton className="h-4 w-44 max-w-full" />
                            <Skeleton className="h-3 w-36 max-w-[75%]" />
                          </div>
                          <Skeleton className="h-4 w-20 shrink-0" />
                        </div>
                      ))}
                    </div>
                  )}
                  {!eligibleSettlementLoading &&
                    eligibleSettlementTransactions.length === 0 && (
                      <div>
                        <EmptyState
                          icon={
                            <Receipt className="h-6 w-6 text-muted-foreground" />
                          }
                          titleText="Pagamento não encontrado"
                          bodyText="Seu banco pode levar alguns minutos para disponibilizar a transação. Tente novamente em instantes."
                        />
                      </div>
                    )}
                  {!eligibleSettlementLoading &&
                    currentWindowTransactions.map(transaction => (
                      <SelectableTransactionRowComponent
                        key={transaction.id}
                        title={transaction.name}
                        subtitle={formatBrazilDate(
                          new Date(transaction.dateTime),
                          "dd 'de' MMM, HH:mm"
                        )}
                        amountLabel={formatCurrency(transaction.amount)}
                        isSelected={selectedSettlementTxIds.has(transaction.id)}
                        onToggle={() =>
                          setSelectedSettlementTxIds(current => {
                            const next = new Set(current);
                            if (next.has(transaction.id)) {
                              next.delete(transaction.id);
                            } else {
                              next.add(transaction.id);
                            }
                            return next;
                          })
                        }
                      />
                    ))}
                  {!eligibleSettlementLoading &&
                    visibleCheckpointSegments.map((segment, index) => {
                      const checkpointDate = new Date(segment.checkpointAt);
                      const expanded = expandedCheckpointIds.has(
                        segment.checkpointAt
                      );
                      const isRevealing = revealingCheckpointIds.has(
                        segment.checkpointAt
                      );

                      return (
                        <div
                          key={`settlement-checkpoint-${segment.checkpointAt}`}
                          className="pt-2"
                        >
                          <div className="flex items-center gap-2 py-6">
                            <div className="h-px flex-1 bg-border" />
                            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                              {`CONTAS ACERTADAS • ${formatBrazilDate(
                                checkpointDate,
                                "dd MMM"
                              ).toUpperCase()}`}
                            </p>
                            <div className="h-px flex-1 bg-border" />
                          </div>
                          {!expanded ? (
                            <div className="pt-2">
                              <Button
                                type="button"
                                variant="outline"
                                className="w-full text-primary"
                                onClick={() =>
                                  handleExpandCheckpoint(
                                    segment.checkpointAt,
                                    index
                                  )
                                }
                              >
                                Mostrar todos os itens
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-3 pt-2">
                              {isRevealing ? (
                                <div className="flex justify-center py-2">
                                  <Spinner
                                    className="h-8 w-8"
                                    aria-label="Carregando histórico"
                                  />
                                </div>
                              ) : (
                                <>
                                  {segment.transactions.map(transaction => (
                                    <SelectableTransactionRowComponent
                                      key={transaction.id}
                                      title={transaction.name}
                                      subtitle={formatBrazilDate(
                                        new Date(transaction.dateTime),
                                        "dd 'de' MMM, HH:mm"
                                      )}
                                      amountLabel={formatCurrency(
                                        transaction.amount
                                      )}
                                      isSelected={selectedSettlementTxIds.has(
                                        transaction.id
                                      )}
                                      onToggle={() =>
                                        setSelectedSettlementTxIds(current => {
                                          const next = new Set(current);
                                          if (next.has(transaction.id)) {
                                            next.delete(transaction.id);
                                          } else {
                                            next.add(transaction.id);
                                          }
                                          return next;
                                        })
                                      }
                                    />
                                  ))}
                                  {segment.transactions.length === 0 ? (
                                    <div className="rounded-xl border bg-white px-4 py-3 text-center text-sm text-muted-foreground">
                                      Nenhum item neste checkpoint
                                    </div>
                                  ) : null}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </>
            ) : null}

            {settleStep === "register.selectMember" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>Selecionar quem recebeu</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-3 pb-6">
                  {settleMemberOptions.map(member => {
                    const isSelected =
                      selectedRegisterMemberId === member.userId;
                    const amountCents =
                      youOweAmountByUserId.get(member.userId) ?? 0;
                    const displayName = getDisplayName(member.user);
                    return (
                      <IdentityValueRowComponent
                        key={member.id}
                        name={displayName}
                        imageUrl={member.user?.imageUrl}
                        value={formatCurrency(amountCents / 100)}
                        isSelected={isSelected}
                        onClick={() =>
                          setSelectedRegisterMemberId(current =>
                            current === member.userId ? null : member.userId
                          )
                        }
                      />
                    );
                  })}
                </div>
              </>
            ) : null}

            {settleStep === "register.confirmHistorical" ? (
              <>
                <DrawerHeader className="px-0 pb-6 pt-10 text-center">
                  <DrawerTitle>Desfazer acerto de contas</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-3 pb-8 text-center text-sm text-muted-foreground">
                  <p>
                    Você selecionou um pagamento anterior a um ponto de contas
                    acertadas. Por causa disso, os pontos afetados serão
                    desfeitos. Deseja continuar?
                  </p>
                </div>
              </>
            ) : null}

            {settleStep === "register.success" ? (
              <div className="py-8">
                <EmptyState
                  icon={successIcon}
                  titleText="Pagamento registrado"
                  bodyText={
                    registerBatchSummary
                      ? registerBatchSummary.failureCount > 0
                        ? `${registerBatchSummary.successCount} ${registerBatchSummary.successCount === 1 ? "pagamento registrado" : "pagamentos registrados"}. ${registerBatchSummary.failureCount} ${registerBatchSummary.failureCount === 1 ? "falhou" : "falharam"}.`
                        : `${registerBatchSummary.successCount} ${registerBatchSummary.successCount === 1 ? "pagamento registrado com sucesso" : "pagamentos registrados com sucesso"}.`
                      : "Os saldos do grupo foram atualizados."
                  }
                />
              </div>
            ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
