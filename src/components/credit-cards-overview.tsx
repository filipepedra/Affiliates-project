"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CreditCard } from "lucide-react";
import { BankLogo } from "@/components/bank-logo";
import { CreditCardNetworkLogo } from "@/components/credit-card-network-logo";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import {
  useCreditCardStatementTransactions,
  type CreditCardStatementTransactionsHookResult,
} from "@/hooks/use-unified-transactions";
import { CreditCardStatementList } from "@/components/credit-card-statement-list";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useState, useEffect, useRef } from "react";
import { formatCurrency } from "@/lib/utils";

interface CreditCardsOverviewProps {
  creditCards?: SerializedCreditCard[];
  isLoadingCreditCards?: boolean;
  showTransactions?: boolean;
  useCreditCardStatementTransactionsHook?: (
    cardId?: string
  ) => CreditCardStatementTransactionsHookResult;
}

export function CreditCardsOverview({
  creditCards: propCreditCards,
  isLoadingCreditCards: propIsLoadingCreditCards,
  showTransactions = true,
  useCreditCardStatementTransactionsHook = useCreditCardStatementTransactions,
}: CreditCardsOverviewProps = {}) {
  // If props are provided, disable the hook to avoid fetching twice
  const shouldEnableHook =
    propCreditCards === undefined && propIsLoadingCreditCards === undefined;
  const {
    creditCards: hookCreditCards,
    isLoadingCreditCards: hookIsLoadingCreditCards,
  } = useCreditCards(shouldEnableHook);

  // Use props if provided, otherwise fall back to hook
  const creditCards = propCreditCards ?? hookCreditCards;
  const isLoadingCreditCards =
    propIsLoadingCreditCards ?? hookIsLoadingCreditCards;
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const statementListRef = useRef<HTMLDivElement>(null);
  const previousCardIdRef = useRef<string | null>(null);

  // Calculate total bill amount
  const totalBillAmount = creditCards.reduce(
    (acc, card) => acc + (card.selectedBill?.billTotalAmount || 0),
    0
  );
  const totalCards = creditCards.length;

  // Get current active card
  const currentCard = creditCards[current] || null;
  const canNavigateBetweenCards = totalCards > 1;

  const {
    transactions: currentCardTransactions,
    hasMore,
    fetchNextPage,
    isLoadingTransactions,
    isFetchingNextPage,
    errorTransactions,
  } = useCreditCardStatementTransactionsHook(
    showTransactions && currentCard ? currentCard.id : undefined
  );
  // Handle carousel navigation
  useEffect(() => {
    if (!api) return;

    const handleSelect = () => {
      setCurrent(api.selectedScrollSnap());
    };

    handleSelect();
    api.on("reInit", handleSelect);
    api.on("select", handleSelect);
    return () => {
      api.off("reInit", handleSelect);
      api.off("select", handleSelect);
    };
  }, [api]);

  useEffect(() => {
    const currentCardId = currentCard?.id ?? null;
    if (
      previousCardIdRef.current &&
      currentCardId &&
      previousCardIdRef.current !== currentCardId
    ) {
      statementListRef.current?.scrollIntoView({
        block: "start",
        behavior: "auto",
      });
    }

    previousCardIdRef.current = currentCardId;
  }, [currentCard?.id]);

  const handlePreviousCard = () => {
    if (!canNavigateBetweenCards) return;

    if (!api) {
      setCurrent(previous =>
        previous === 0 ? totalCards - 1 : previous - 1
      );
      return;
    }

    api.scrollPrev();
  };

  const handleNextCard = () => {
    if (!canNavigateBetweenCards) return;

    if (!api) {
      setCurrent(previous =>
        previous === totalCards - 1 ? 0 : previous + 1
      );
      return;
    }

    api.scrollNext();
  };

  if (isLoadingCreditCards) {
    return (
      <CreditCardSection totalBillAmount={0}>
        <div className="px-12">
          <Carousel className="w-full">
            <CarouselContent className="flex items-center justify-center min-h-[200px]">
              <CarouselItem className="flex items-center justify-center">
                <div className="w-full max-w-[500px] flex justify-center">
                  <div className="w-full max-w-[400px]">
                    <Skeleton className="h-32 w-full" />
                  </div>
                </div>
              </CarouselItem>
            </CarouselContent>
          </Carousel>
        </div>
      </CreditCardSection>
    );
  }

  if (creditCards.length === 0) {
    return (
      <CreditCardSection totalBillAmount={0}>
        <div className="px-12">
          <Carousel className="w-full">
            <CarouselContent className="flex items-center justify-center min-h-[200px]">
              <CarouselItem className="flex items-center justify-center">
                <div className="w-full max-w-[500px] flex justify-center">
                  <div className="w-full max-w-[400px]">
                    <div className="text-center py-8">
                      <CreditCard className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                      <p className="text-muted-foreground">
                        Nenhum cartão de crédito encontrado.
                      </p>
                      <p className="text-sm text-muted-foreground mt-2">
                        Conecte sua conta bancária para ver seus cartões de
                        crédito.
                      </p>
                    </div>
                  </div>
                </div>
              </CarouselItem>
            </CarouselContent>
          </Carousel>
        </div>
      </CreditCardSection>
    );
  }

  return (
    <div className="space-y-6">
      {/* Credit Cards Carousel */}
      <CreditCardSection totalBillAmount={totalBillAmount}>
        <div className="px-12">
          <Carousel
            className="w-full"
            setApi={setApi}
            opts={{ loop: canNavigateBetweenCards }}
          >
            <CarouselContent className="flex items-center justify-center min-h-[200px]">
              {creditCards.map(card => {
                const totalLimit = card.normalizedLimit?.limitAmount || 0;

                return (
                  <CarouselItem
                    key={card.id}
                    className="flex items-center justify-center"
                  >
                    <div className="w-full max-w-[500px] flex justify-center">
                      <div className="w-full max-w-[400px]">
                        <CreditCardItem card={card} totalLimit={totalLimit} />
                      </div>
                    </div>
                  </CarouselItem>
                );
              })}
            </CarouselContent>
            <CarouselPrevious
              disabled={!canNavigateBetweenCards}
              onClick={handlePreviousCard}
            />
            <CarouselNext
              disabled={!canNavigateBetweenCards}
              onClick={handleNextCard}
            />
          </Carousel>
        </div>
      </CreditCardSection>

      {/* Transactions list for current card */}
      {showTransactions && currentCard && (
        <>
          {isLoadingTransactions ? (
            <div className="rounded-lg border border-gray-200 p-4 space-y-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : errorTransactions ? (
            <div className="rounded-lg border border-gray-200 p-6 text-center">
              <p className="text-sm text-muted-foreground">
                Não foi possível carregar o extrato deste cartão.
              </p>
            </div>
          ) : currentCardTransactions.length === 0 ? (
            <div className="rounded-lg border border-gray-200 p-6 text-center">
              <p className="text-sm text-muted-foreground">
                Nenhuma transação visível até hoje para este cartão.
              </p>
            </div>
          ) : (
            <div ref={statementListRef}>
              <CreditCardStatementList
                transactions={currentCardTransactions}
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

interface CreditCardItemProps {
  card: SerializedCreditCard;
  totalLimit: number;
}

// Separate component for credit card item to avoid hook issues
function CreditCardItem({ card, totalLimit }: CreditCardItemProps) {
  const currentBill = card.selectedBill;

  return (
    <div className="rounded-lg border p-3 pb-2 w-full">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-1">
          <BankLogo
            logo={card.organization.logo || undefined}
            name={card.bankName.shortName}
            size="2xl"
          />
          <div>
            <p className="font-medium leading-[18px]">
              {card.bankName.shortName}
            </p>
            <p className="text-sm text-muted-foreground">{card.name}</p>
          </div>
        </div>
        <div className="flex space-x-2">
          <CreditCardNetworkLogo network={card.creditCardNetwork} size="lg" />
        </div>
      </div>

      <div className="mt-8 flex justify-between">
        <div>
          <p className="text-sm font-medium">Fatura</p>
          <p className="text-sm">
            {currentBill ? formatCurrency(currentBill.billTotalAmount) : "N/A"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium">Limite</p>
          <p className="text-sm">{formatCurrency(totalLimit)}</p>
        </div>
      </div>

      <div className="mt-3 pt-2 border-t">
        <div className="flex justify-center items-center space-x-2">
          <p className="text-xs font-medium text-muted-foreground">
            Vencimento
          </p>
          <p className="text-xs text-muted-foreground">
            {currentBill
              ? format(new Date(currentBill.dueDate), "dd/MM/yyyy", {
                  locale: ptBR,
                })
              : "N/A"}
          </p>
        </div>
      </div>
    </div>
  );
}

function CreditCardSection({
  children,
  totalBillAmount,
}: {
  children: React.ReactNode;
  totalBillAmount: number;
}) {
  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="flex items-center justify-center relative">
          <div className="flex flex-col items-center">
            <span className="text-lg font-normal pt-2">Fatura total</span>
            <span className="text-3xl font-bold">
              {formatCurrency(totalBillAmount)}
            </span>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
