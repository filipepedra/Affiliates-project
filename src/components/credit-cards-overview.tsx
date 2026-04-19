"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CreditCard, Check } from "lucide-react";
import { BankLogo } from "@/components/bank-logo";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useCreditCardStatementTransactions,
  type CreditCardStatementTransactionsHookResult as StatementHookResult,
} from "@/hooks/use-unified-transactions";
import { CreditCardStatementList } from "@/components/credit-card-statement-list";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn, formatCurrency } from "@/lib/utils";

const CREDIT_CARD_STATEMENT_PAGE_SIZE = 20;

function formatCreditCardNetworkLabel(card: SerializedCreditCard) {
  const preferredLabel = card.networkAdditionalInfo?.trim() || card.creditCardNetwork;

  if (!preferredLabel) {
    return "Cartao de credito";
  }

  return preferredLabel
    .toLocaleLowerCase("pt-BR")
    .split(/[_\s]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getCreditCardSortAmount(card: SerializedCreditCard) {
  return card.selectedBill?.billTotalAmount ?? Number.NEGATIVE_INFINITY;
}

interface CreditCardsOverviewProps {
  creditCards?: SerializedCreditCard[];
  isLoadingCreditCards?: boolean;
  showTransactions?: boolean;
  accountSelectionScopeKey?: string;
  useCreditCardStatementTransactionsHook?: (
    cardIds: string[],
    options?: { enabled?: boolean; limit?: number }
  ) => StatementHookResult;
}

export function CreditCardsOverview({
  creditCards: propCreditCards,
  isLoadingCreditCards: propIsLoadingCreditCards,
  showTransactions = true,
  accountSelectionScopeKey,
  useCreditCardStatementTransactionsHook = useCreditCardStatementTransactions,
}: CreditCardsOverviewProps = {}) {
  const shouldEnableHook =
    propCreditCards === undefined && propIsLoadingCreditCards === undefined;
  const {
    creditCards: hookCreditCards,
    isLoadingCreditCards: hookIsLoadingCreditCards,
  } = useCreditCards(shouldEnableHook);

  const creditCards = propCreditCards ?? hookCreditCards;
  const isLoadingCreditCards =
    propIsLoadingCreditCards ?? hookIsLoadingCreditCards;
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const statementListRef = useRef<HTMLDivElement>(null);
  const previousStatementSelectionRef = useRef<string | null>(null);
  const sortedCreditCards = useMemo(
    () =>
      [...creditCards].sort((leftCard, rightCard) => {
        const amountDifference =
          getCreditCardSortAmount(rightCard) - getCreditCardSortAmount(leftCard);

        if (amountDifference !== 0) {
          return amountDifference;
        }

        return formatCreditCardNetworkLabel(leftCard).localeCompare(
          formatCreditCardNetworkLabel(rightCard),
          "pt-BR"
        );
      }),
    [creditCards]
  );

  const allCardIds = useMemo(
    () => sortedCreditCards.map(card => card.id),
    [sortedCreditCards]
  );
  const selectedCardsResetKey = useMemo(
    () =>
      `${accountSelectionScopeKey ?? "default"}:${[...allCardIds]
        .sort()
        .join(",")}`,
    [accountSelectionScopeKey, allCardIds]
  );
  const previousSelectedCardsResetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setSelectedCardIds(currentSelectedCardIds => {
      const previousResetKey = previousSelectedCardsResetKeyRef.current;
      previousSelectedCardsResetKeyRef.current = selectedCardsResetKey;

      if (
        previousResetKey === null ||
        previousResetKey !== selectedCardsResetKey ||
        currentSelectedCardIds.length === 0
      ) {
        return allCardIds;
      }

      return currentSelectedCardIds;
    });
  }, [allCardIds, selectedCardsResetKey]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const getNavigationType = () => {
      if (typeof window.performance?.getEntriesByType !== "function") {
        return null;
      }

      const [entry] = window.performance.getEntriesByType(
        "navigation"
      ) as PerformanceNavigationTiming[];

      return entry?.type ?? null;
    };

    const resetSelectionToAllCards = () => {
      setSelectedCardIds(allCardIds);
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || getNavigationType() === "reload") {
        resetSelectionToAllCards();
      }
    };

    if (getNavigationType() === "reload") {
      resetSelectionToAllCards();
    }

    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [allCardIds]);

  const effectiveSelectedCardIds = useMemo(
    () => (selectedCardIds.length > 0 ? selectedCardIds : allCardIds),
    [allCardIds, selectedCardIds]
  );
  const selectedCardIdsSet = useMemo(
    () => new Set(effectiveSelectedCardIds),
    [effectiveSelectedCardIds]
  );
  const selectedCards = useMemo(
    () => sortedCreditCards.filter(card => selectedCardIdsSet.has(card.id)),
    [selectedCardIdsSet, sortedCreditCards]
  );
  const totalBillAmount = useMemo(
    () =>
      selectedCards.reduce(
        (acc, card) => acc + (card.selectedBill?.billTotalAmount || 0),
        0
      ),
    [selectedCards]
  );
  const selectionLabel =
    selectedCards.length === 1
      ? "o cartão selecionado"
      : "os cartões selecionados";
  const selectionLabelGenitive =
    selectedCards.length === 1
      ? "do cartão selecionado"
      : "dos cartões selecionados";

  const {
    transactions: statementTransactions,
    hasMore,
    fetchNextPage,
    isLoadingTransactions,
    isFetchingNextPage,
    errorTransactions,
  } = useCreditCardStatementTransactionsHook(effectiveSelectedCardIds, {
    enabled: showTransactions && effectiveSelectedCardIds.length > 0,
    limit: CREDIT_CARD_STATEMENT_PAGE_SIZE,
  });

  useEffect(() => {
    const currentSelectionSignature = effectiveSelectedCardIds.join(",");
    if (
      previousStatementSelectionRef.current &&
      previousStatementSelectionRef.current !== currentSelectionSignature
    ) {
      statementListRef.current?.scrollIntoView({
        block: "start",
        behavior: "auto",
      });
    }

    previousStatementSelectionRef.current = currentSelectionSignature;
  }, [effectiveSelectedCardIds]);

  const handleCardClick = (cardId: string) => {
    setSelectedCardIds(currentSelectedCardIds => {
      const currentIds =
        currentSelectedCardIds.length > 0 ? currentSelectedCardIds : allCardIds;
      const isCurrentlySelected = currentIds.includes(cardId);

      if (currentIds.length === allCardIds.length) {
        return [cardId];
      }

      if (isCurrentlySelected && currentIds.length === 1) {
        return currentIds;
      }

      if (isCurrentlySelected) {
        return currentIds.filter(id => id !== cardId);
      }

      return [...currentIds, cardId];
    });
  };

  if (isLoadingCreditCards) {
    return (
      <CreditCardSection totalBillAmount={0}>
        <div className="space-y-3">
          <Skeleton className="h-[72px] w-full rounded-[12px]" />
          <Skeleton className="h-[72px] w-full rounded-[12px]" />
          <Skeleton className="h-[72px] w-full rounded-[12px]" />
        </div>
      </CreditCardSection>
    );
  }

  if (creditCards.length === 0) {
    return (
      <CreditCardSection totalBillAmount={0}>
        <div className="rounded-[12px] border border-dashed border-[#dbe3ef] bg-white px-6 py-10 text-center">
          <CreditCard className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <p className="text-muted-foreground">
            Nenhum cartão de crédito encontrado.
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Conecte sua conta bancária para ver seus cartões de crédito.
          </p>
        </div>
      </CreditCardSection>
    );
  }

  return (
    <div className="space-y-6">
      <CreditCardSection totalBillAmount={totalBillAmount}>
        <div className="space-y-4">
          <div
            className={cn(
              "grid gap-3",
              sortedCreditCards.length === 1
                ? "grid-cols-1"
                : sortedCreditCards.length === 2
                  ? "grid-cols-1 md:grid-cols-2"
                  : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
            )}
          >
            {sortedCreditCards.map(card => (
              <CreditCardSelectorRow
                key={card.id}
                card={card}
                isSelected={selectedCardIdsSet.has(card.id)}
                onClick={() => handleCardClick(card.id)}
              />
            ))}
          </div>
        </div>
      </CreditCardSection>

      {showTransactions && effectiveSelectedCardIds.length > 0 && (
        <>
          {isLoadingTransactions ? (
            <div className="rounded-[12px] border border-[#e5e7eb] bg-white p-4 space-y-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : errorTransactions ? (
            <div className="rounded-[12px] border border-[#e5e7eb] bg-white p-6 text-center">
              <p className="text-sm text-muted-foreground">
                Não foi possível carregar o extrato {selectionLabelGenitive}.
              </p>
            </div>
          ) : statementTransactions.length === 0 ? (
            <div className="rounded-[12px] border border-[#e5e7eb] bg-white p-6 text-center">
              <p className="text-sm text-muted-foreground">
                Nenhuma transação visível até hoje para {selectionLabel}.
              </p>
            </div>
          ) : (
            <div ref={statementListRef}>
              <CreditCardStatementList
                transactions={statementTransactions}
                hasMore={hasMore}
                isFetchingNextPage={isFetchingNextPage}
                fetchNextPage={fetchNextPage}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface CreditCardSelectorRowProps {
  card: SerializedCreditCard;
  isSelected: boolean;
  onClick: () => void;
}

function CreditCardSelectorRow({
  card,
  isSelected,
  onClick,
}: CreditCardSelectorRowProps) {
  const currentBill = card.selectedBill;
  const dueDate = currentBill?.dueDate
    ? format(new Date(currentBill.dueDate), "dd/MM", {
        locale: ptBR,
      })
    : "N/A";
  const billAmount = currentBill
    ? formatCurrency(currentBill.billTotalAmount)
    : "N/A";
  const limitAmount = card.normalizedLimit?.limitAmount;
  const limitLabel =
    limitAmount !== undefined ? formatCurrency(limitAmount) : "N/A";
  const primaryLabel = formatCreditCardNetworkLabel(card);

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      aria-label={`${primaryLabel} ${billAmount} ${dueDate}`}
      onClick={onClick}
      className={cn(
        "flex h-[72px] min-w-0 items-center gap-3 rounded-[12px] border px-3 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0630ea] focus-visible:ring-offset-2",
        isSelected
          ? "border-[#d8e1f0] bg-white shadow-[0px_6px_14px_rgba(15,23,42,0.05)]"
          : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1] hover:bg-[#fbfdff]"
      )}
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f2f4f7]">
        <BankLogo
          logo={card.organization.logo || undefined}
          name={card.bankName.shortName}
          size="md"
        />
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium leading-5 text-[#020817]">
            {primaryLabel}
          </p>
          <p className="mt-0.5 truncate text-[11px] leading-4 text-[#94a3b8]">
            Vence {dueDate}
          </p>
        </div>

        <div className="min-w-0 text-right">
          <p className="truncate text-sm font-medium leading-5 text-[#020817]">
            {billAmount}
          </p>
          <p className="mt-0.5 truncate text-[11px] leading-4 text-[#94a3b8]">
            Limite {limitLabel}
          </p>
        </div>
      </div>

      <span
        className={cn(
          "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border transition-colors",
          isSelected
            ? "border-[#0630ea] bg-[#0630ea] text-white"
            : "border-[#d5dbe5] bg-white text-transparent"
        )}
      >
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    </button>
  );
}

function CreditCardSection({
  children,
  totalBillAmount,
}: {
  children: ReactNode;
  totalBillAmount: number;
}) {
  return (
    <Card className="border-[#e5e7eb] shadow-none">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-center relative">
          <div className="flex flex-col items-center">
            <span className="text-lg font-normal pt-2">Fatura total</span>
            <span className="text-3xl font-bold">
              {formatCurrency(totalBillAmount)}
            </span>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}
