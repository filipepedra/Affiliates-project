"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { CreditCard, Eye, EyeOff } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useCreditCards } from "@/hooks/use-credit-cards";
import { Skeleton } from "@/components/ui/skeleton";
import type { SerializedCreditCard } from "@/lib/serializers/credit-card";
import { isAfter, format } from "date-fns";
import { ptBR } from "date-fns/locale";

// Use the raw types from the credit card schema
type CreditCardLimit = SerializedCreditCard["limits"][0];
type CreditCardBill = SerializedCreditCard["bills"][0];

export function CreditCardsOverview() {
  const { creditCards, isLoadingCreditCards } = useCreditCards();
  const [showCardDetails, setShowCardDetails] = useState<
    Record<string, boolean>
  >({});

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

  // Calculate totals from actual data
  const totalAvailableLimit = creditCardsWithData.reduce(
    (acc, card) => acc + (card.limit?.availableAmount || 0),
    0
  );
  const totalUsedLimit = creditCardsWithData.reduce(
    (acc, card) => acc + (card.limit?.usedAmount || 0),
    0
  );

  const toggleCardVisibility = (cardId: string) => {
    setShowCardDetails(prev => ({
      ...prev,
      [cardId]: !prev[cardId],
    }));
  };

  if (isLoadingCreditCards) {
    return (
      <CreditCardSection>
        <div className="space-y-4">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </CreditCardSection>
    );
  }

  if (creditCards.length === 0) {
    return (
      <CreditCardSection>
        <div className="text-center py-8">
          <CreditCard className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
          <p className="text-muted-foreground">
            Nenhum cartão de crédito encontrado.
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            Conecte sua conta bancária para ver seus cartões de crédito.
          </p>
        </div>
      </CreditCardSection>
    );
  }

  return (
    <CreditCardSection>
      <Tabs defaultValue="all">
        <TabsList className="mb-4 w-full overflow-auto">
          <TabsTrigger value="all">Todos</TabsTrigger>
          {creditCardsWithData.map(card => (
            <TabsTrigger key={card.id} value={card.id}>
              {card.bankName.shortName}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="all">
          <div className="space-y-6">
            {totalAvailableLimit > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-medium">Limite total utilizado</p>
                  <p className="text-sm font-medium">
                    {Math.round((totalUsedLimit / totalAvailableLimit) * 100)}%
                  </p>
                </div>
                <Progress
                  value={(totalUsedLimit / totalAvailableLimit) * 100}
                  className="h-2"
                />
                <div className="flex items-center justify-between mt-2">
                  <p className="text-sm text-muted-foreground">
                    R${" "}
                    {totalUsedLimit.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    R${" "}
                    {totalAvailableLimit.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-4">
              {creditCardsWithData.map(card => {
                const usedLimit = card.limit?.usedAmount || 0;
                const totalLimit = card.limit?.limitAmount || 0;
                const usagePercentage =
                  totalLimit > 0 ? (usedLimit / totalLimit) * 100 : 0;

                return (
                  <CreditCardItem
                    key={card.id}
                    card={card}
                    usedLimit={usedLimit}
                    totalLimit={totalLimit}
                    usagePercentage={usagePercentage}
                    showCardDetails={showCardDetails[card.id]}
                    onToggleVisibility={() => toggleCardVisibility(card.id)}
                  />
                );
              })}
            </div>
          </div>
        </TabsContent>
        {creditCardsWithData.map(card => {
          const usedLimit = card.limit?.usedAmount || 0;
          const totalLimit = card.limit?.limitAmount || 0;
          const usagePercentage =
            totalLimit > 0 ? (usedLimit / totalLimit) * 100 : 0;

          return (
            <TabsContent key={card.id} value={card.id}>
              <CreditCardDetail
                card={card}
                usedLimit={usedLimit}
                totalLimit={totalLimit}
                usagePercentage={usagePercentage}
                showCardDetails={showCardDetails[card.id]}
                onToggleVisibility={() => toggleCardVisibility(card.id)}
              />
            </TabsContent>
          );
        })}
      </Tabs>
    </CreditCardSection>
  );
}

// Types for component props
type CreditCardWithData = SerializedCreditCard & {
  limit: CreditCardLimit | null;
  currentBill: CreditCardBill | null;
};

interface CreditCardItemProps {
  card: CreditCardWithData;
  usedLimit: number;
  totalLimit: number;
  usagePercentage: number;
  showCardDetails: boolean;
  onToggleVisibility: () => void;
}

// Separate component for credit card item to avoid hook issues
function CreditCardItem({
  card,
  usedLimit,
  totalLimit,
  usagePercentage,
  showCardDetails,
  onToggleVisibility,
}: CreditCardItemProps) {
  // Get the most recent bill (closest to current date)
  const currentBill =
    card.bills.length > 0
      ? card.bills.reduce((latest: CreditCardBill, bill: CreditCardBill) => {
          return isAfter(bill.dueDate, latest.dueDate) ? bill : latest;
        })
      : null;

  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-4">
          <div className="rounded-full p-2 bg-primary">
            <CreditCard className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="font-medium">{card.bankName.shortName}</p>
            <p className="text-sm text-muted-foreground">{card.name}</p>
          </div>
        </div>
        <div className="flex space-x-2">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={onToggleVisibility}
                >
                  {showCardDetails ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {showCardDetails ? "Ocultar detalhes" : "Mostrar detalhes"}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      {showCardDetails && (
        <div className="mb-4 space-y-2 rounded-md bg-muted p-3">
          <div className="flex justify-between">
            <span className="text-sm font-medium">Rede:</span>
            <span className="text-sm">{card.creditCardNetwork}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-sm font-medium">Tipo:</span>
            <span className="text-sm">{card.productType}</span>
          </div>
          {card.productAdditionalInfo && (
            <div className="flex justify-between">
              <span className="text-sm font-medium">Info adicional:</span>
              <span className="text-sm">{card.productAdditionalInfo}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-sm font-medium">Última atualização:</span>
            <span className="text-sm">
              {card.lastTransactionUpdate
                ? format(card.lastTransactionUpdate, "dd/MM/yyyy", {
                    locale: ptBR,
                  })
                : "Nunca"}
            </span>
          </div>
        </div>
      )}

      {card.limits.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-medium">Limite utilizado</p>
            <p className="text-sm font-medium">
              {Math.round(usagePercentage)}%
            </p>
          </div>
          <Progress value={usagePercentage} className="h-2" />
          <div className="flex items-center justify-between mt-1">
            <p className="text-sm text-muted-foreground">
              R${" "}
              {usedLimit.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
              })}
            </p>
            <p className="text-sm text-muted-foreground">
              R${" "}
              {totalLimit.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
              })}
            </p>
          </div>
        </div>
      )}

      <div className="mt-4 flex justify-between">
        <div>
          <p className="text-sm font-medium">Próximo vencimento</p>
          <p className="text-sm">
            {currentBill
              ? format(currentBill.dueDate, "dd/MM/yyyy", { locale: ptBR })
              : "N/A"}
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              Ver fatura
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Fatura {card.bankName.shortName}</DialogTitle>
              <DialogDescription>
                {currentBill
                  ? `Detalhes da fatura com vencimento em ${format(currentBill.dueDate, "dd/MM/yyyy", { locale: ptBR })}`
                  : "Nenhuma fatura disponível"}
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              {currentBill ? (
                <div className="rounded-lg border p-4">
                  <div className="flex justify-between mb-2">
                    <span className="font-medium">Valor total:</span>
                    <span className="font-medium">
                      R${" "}
                      {currentBill.billTotalAmount.toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between mb-2">
                    <span className="text-sm">Vencimento:</span>
                    <span className="text-sm">
                      {format(currentBill.dueDate, "dd/MM/yyyy", {
                        locale: ptBR,
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between mb-2">
                    <span className="text-sm">Pagamento mínimo:</span>
                    <span className="text-sm">
                      R${" "}
                      {currentBill.billMinimumAmount.toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="mt-4">
                    <Button className="w-full">Pagar fatura</Button>
                  </div>
                </div>
              ) : (
                <div className="text-center py-4">
                  <p className="text-muted-foreground">
                    Nenhuma fatura disponível no momento.
                  </p>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

// Separate component for credit card detail view
function CreditCardDetail({
  card,
  usedLimit,
  totalLimit,
  usagePercentage,
  showCardDetails,
  onToggleVisibility,
}: CreditCardItemProps) {
  // Get the most recent bill (closest to current date)
  const currentBill =
    card.bills.length > 0
      ? card.bills.reduce((latest: CreditCardBill, bill: CreditCardBill) => {
          return isAfter(bill.dueDate, latest.dueDate) ? bill : latest;
        })
      : null;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <p className="text-xl font-bold">{card.name}</p>
            <p className="text-sm text-muted-foreground">
              {card.creditCardNetwork}
            </p>
          </div>
          <div className="rounded-full p-3 bg-primary">
            <CreditCard className="h-6 w-6 text-white" />
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <div className="mb-4">
              <Button
                variant={showCardDetails ? "default" : "outline"}
                onClick={onToggleVisibility}
              >
                {showCardDetails ? (
                  <>
                    <EyeOff className="mr-2 h-4 w-4" />
                    Ocultar detalhes
                  </>
                ) : (
                  <>
                    <Eye className="mr-2 h-4 w-4" />
                    Mostrar detalhes
                  </>
                )}
              </Button>
            </div>

            {showCardDetails && (
              <div className="mb-4 space-y-2 rounded-md bg-muted p-3">
                <div className="flex justify-between">
                  <span className="text-sm font-medium">Rede:</span>
                  <span className="text-sm">{card.creditCardNetwork}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sm font-medium">Tipo:</span>
                  <span className="text-sm">{card.productType}</span>
                </div>
                {card.productAdditionalInfo && (
                  <div className="flex justify-between">
                    <span className="text-sm font-medium">Info adicional:</span>
                    <span className="text-sm">
                      {card.productAdditionalInfo}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-sm font-medium">
                    Última atualização:
                  </span>
                  <span className="text-sm">
                    {card.lastTransactionUpdate
                      ? format(card.lastTransactionUpdate, "dd/MM/yyyy", {
                          locale: ptBR,
                        })
                      : "Nunca"}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div>
            {card.limits.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm font-medium">Limite utilizado</p>
                  <p className="text-sm font-medium">
                    {Math.round(usagePercentage)}%
                  </p>
                </div>
                <Progress value={usagePercentage} className="h-2" />
                <div className="flex items-center justify-between mt-1">
                  <p className="text-sm text-muted-foreground">
                    R${" "}
                    {usedLimit.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    R${" "}
                    {totalLimit.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                    })}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-4">
              <p className="text-sm font-medium">Próximo vencimento</p>
              <p className="text-sm">
                {currentBill
                  ? format(currentBill.dueDate, "dd/MM/yyyy", { locale: ptBR })
                  : "N/A"}
              </p>
            </div>

            <div className="mt-4">
              <Dialog>
                <DialogTrigger asChild>
                  <Button>Ver fatura</Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-[425px]">
                  <DialogHeader>
                    <DialogTitle>Fatura {card.bankName.shortName}</DialogTitle>
                    <DialogDescription>
                      {currentBill
                        ? `Detalhes da fatura com vencimento em ${format(currentBill.dueDate, "dd/MM/yyyy", { locale: ptBR })}`
                        : "Nenhuma fatura disponível"}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="py-4">
                    {currentBill ? (
                      <div className="rounded-lg border p-4">
                        <div className="flex justify-between mb-2">
                          <span className="font-medium">Valor total:</span>
                          <span className="font-medium">
                            R${" "}
                            {currentBill.billTotalAmount.toLocaleString(
                              "pt-BR",
                              {
                                minimumFractionDigits: 2,
                              }
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between mb-2">
                          <span className="text-sm">Vencimento:</span>
                          <span className="text-sm">
                            {format(currentBill.dueDate, "dd/MM/yyyy", {
                              locale: ptBR,
                            })}
                          </span>
                        </div>
                        <div className="flex justify-between mb-2">
                          <span className="text-sm">Pagamento mínimo:</span>
                          <span className="text-sm">
                            R${" "}
                            {currentBill.billMinimumAmount.toLocaleString(
                              "pt-BR",
                              {
                                minimumFractionDigits: 2,
                              }
                            )}
                          </span>
                        </div>
                        <div className="mt-4">
                          <Button className="w-full">Pagar fatura</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-4">
                        <p className="text-muted-foreground">
                          Nenhuma fatura disponível no momento.
                        </p>
                      </div>
                    )}
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CreditCardSection({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Cartões de Crédito</CardTitle>
        <CardDescription>Acompanhe seus limites e faturas</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
