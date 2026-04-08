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
import { useCreditCardTransactions } from "@/hooks/use-credit-card-transactions";
import { RecentTransactionsList } from "@/components/recent-transactions-list";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";
import { DEFAULT_CURRENCY } from "@/lib/constants/currency";
import { isAfter, format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useState, useEffect } from "react";

// Use the raw types from the credit card schema
type CreditCardLimit = SerializedCreditCard["limits"][0];
type CreditCardBill = SerializedCreditCard["bills"][0];

interface CreditCardsOverviewProps {
  creditCards?: SerializedCreditCard[];
  isLoadingCreditCards?: boolean;
  showTransactions?: boolean;
}

export function CreditCardsOverview({
  creditCards: propCreditCards,
  isLoadingCreditCards: propIsLoadingCreditCards,
  showTransactions = true,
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

  // Get limits and bills for each credit card
  const creditCardsWithData = creditCards.map(card => {
    // Get the most recent bill (closest to current date)
    const currentBill =
      card.bills.length > 0
        ? card.bills.reduce((latest, bill) => {
            return isAfter(bill.dueDate, latest.dueDate) ? bill : latest;
          })
        : null;

    // TODO: Perhaps get the limit with the matching identificationNumber?
    // Get the main limit (usually the first one)
    const mainLimit = card.limits.length > 0 ? card.limits[0] : null;

    return {
      ...card,
      limit: mainLimit,
      currentBill,
    };
  });

  // Calculate total bill amount
  const totalBillAmount = creditCardsWithData.reduce(
    (acc, card) => acc + (card.currentBill?.billTotalAmount || 0),
    0
  );

  // Get current active card
  const currentCard = creditCardsWithData[current] || null;

  // Get transactions for current card only if showTransactions is true
  const { transactions: currentCardTransactions } = useCreditCardTransactions(
    showTransactions && currentCard ? currentCard.id : ""
  );

  // Normalize credit card transactions to match RecentTransactionsList format
  const normalizedTransactions = currentCardTransactions.map(transaction => ({
    id: transaction.id,
    accountId: transaction.creditCardAccountId,
    name: transaction.transactionName,
    type: transaction.transactionType,
    paymentType: transaction.paymentType || "A_VISTA",
    amount: transaction.brazilianAmount?.amount ?? transaction.amount.amount,
    currency: DEFAULT_CURRENCY,
    brazilianAmount:
      transaction.brazilianAmount?.amount ?? transaction.amount.amount,
    originalAmount: transaction.amount.amount,
    originalCurrency: transaction.amount.currency,
    sourceType: undefined,
    isManual: undefined,
    manualTransactionId: undefined,
    creditDebitType: transaction.creditDebitType,
    dateTime: transaction.billPostDate ?? transaction.transactionDateTime,
    counterparty: undefined, // Credit card transactions don't have counterparty
  }));

  // Handle carousel navigation
  useEffect(() => {
    if (!api) return;

    const handleSelect = () => {
      setCurrent(api.selectedScrollSnap());
    };

    api.on("select", handleSelect);
    return () => {
      api.off("select", handleSelect);
    };
  }, [api]);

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
          <Carousel className="w-full" setApi={setApi}>
            <CarouselContent className="flex items-center justify-center min-h-[200px]">
              {creditCardsWithData.map(card => {
                const totalLimit = card.limit?.limitAmount || 0;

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
            <CarouselPrevious />
            <CarouselNext />
          </Carousel>
        </div>
      </CreditCardSection>

      {/* Transactions list for current card */}
      {currentCard && normalizedTransactions.length > 0 && (
        <RecentTransactionsList transactions={normalizedTransactions} />
      )}
    </div>
  );
}

// Types for component props
type CreditCardWithData = SerializedCreditCard & {
  limit: CreditCardLimit | null;
  currentBill: CreditCardBill | null;
};

interface CreditCardItemProps {
  card: CreditCardWithData;
  totalLimit: number;
}

// Separate component for credit card item to avoid hook issues
function CreditCardItem({ card, totalLimit }: CreditCardItemProps) {
  // Get the most recent bill (closest to current date)
  const currentBill =
    card.bills.length > 0
      ? card.bills.reduce((latest: CreditCardBill, bill: CreditCardBill) => {
          return isAfter(bill.dueDate, latest.dueDate) ? bill : latest;
        })
      : null;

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
            {currentBill
              ? `R$ ${currentBill.billTotalAmount.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`
              : "N/A"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium">Limite</p>
          <p className="text-sm">
            R${" "}
            {totalLimit.toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
            })}
          </p>
        </div>
      </div>

      <div className="mt-3 pt-2 border-t">
        <div className="flex justify-center items-center space-x-2">
          <p className="text-xs font-medium text-muted-foreground">
            Vencimento
          </p>
          <p className="text-xs text-muted-foreground">
            {currentBill
              ? format(currentBill.dueDate, "dd/MM/yyyy", { locale: ptBR })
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
              R${" "}
              {totalBillAmount.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
