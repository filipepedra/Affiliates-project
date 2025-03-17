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
import {
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  AlertCircle,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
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

// Mock data - would come from API in real application
const creditCards = [
  {
    id: "1",
    bankName: "Banco do Brasil",
    cardType: "Visa Platinum",
    cardNumber: "4539 **** **** 1234",
    expiryDate: "12/25",
    cvv: "***",
    availableLimit: 10000,
    usedLimit: 3500,
    dueDate: "2023-08-10",
    color: "#0070af",
    isBlocked: false,
    isVirtual: false,
    isContactless: true,
  },
  {
    id: "2",
    bankName: "Nubank",
    cardType: "Mastercard Gold",
    cardNumber: "5200 **** **** 5678",
    expiryDate: "09/26",
    cvv: "***",
    availableLimit: 5000,
    usedLimit: 1200,
    dueDate: "2023-08-15",
    color: "#820ad1",
    isBlocked: false,
    isVirtual: false,
    isContactless: true,
  },
  {
    id: "3",
    bankName: "Itaú",
    cardType: "Visa Infinite",
    cardNumber: "4929 **** **** 9012",
    expiryDate: "03/27",
    cvv: "***",
    availableLimit: 25000,
    usedLimit: 8700,
    dueDate: "2023-08-05",
    color: "#ec7000",
    isBlocked: false,
    isVirtual: true,
    isContactless: true,
  },
];

export function CreditCardsOverview() {
  const [cards, setCards] = useState(creditCards);
  const [showCardDetails, setShowCardDetails] = useState<
    Record<string, boolean>
  >({});
  const { toast } = useToast();

  const totalAvailableLimit = cards.reduce(
    (acc, card) => acc + card.availableLimit,
    0,
  );
  const totalUsedLimit = cards.reduce((acc, card) => acc + card.usedLimit, 0);

  const toggleCardVisibility = (cardId: string) => {
    setShowCardDetails((prev) => ({
      ...prev,
      [cardId]: !prev[cardId],
    }));
  };

  const toggleCardBlock = (cardId: string) => {
    setCards(
      cards.map((card) =>
        card.id === cardId ? { ...card, isBlocked: !card.isBlocked } : card,
      ),
    );

    const card = cards.find((c) => c.id === cardId);

    toast({
      title: card?.isBlocked ? "Cartão desbloqueado" : "Cartão bloqueado",
      description: `O cartão ${card?.cardType} foi ${card?.isBlocked ? "desbloqueado" : "bloqueado"} com sucesso.`,
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cartões de Crédito</CardTitle>
        <CardDescription>Acompanhe seus limites e faturas</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all">
          <TabsList className="mb-4 w-full overflow-auto">
            <TabsTrigger value="all">Todos</TabsTrigger>
            {cards.map((card) => (
              <TabsTrigger key={card.id} value={card.id}>
                {card.bankName}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="all">
            <div className="space-y-6">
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

              <div className="space-y-4">
                {cards.map((card) => (
                  <div
                    key={card.id}
                    className={`rounded-lg border p-4 ${card.isBlocked ? "bg-muted/50" : ""}`}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center space-x-4">
                        <div
                          className="rounded-full p-2"
                          style={{ backgroundColor: card.color }}
                        >
                          <CreditCard className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <p className="font-medium">{card.bankName}</p>
                          <p className="text-sm text-muted-foreground">
                            {card.cardType}
                          </p>
                        </div>
                      </div>
                      <div className="flex space-x-2">
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="outline"
                                size="icon"
                                onClick={() => toggleCardVisibility(card.id)}
                              >
                                {showCardDetails[card.id] ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {showCardDetails[card.id]
                                ? "Ocultar detalhes"
                                : "Mostrar detalhes"}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>

                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="outline"
                                size="icon"
                                onClick={() => toggleCardBlock(card.id)}
                              >
                                {card.isBlocked ? (
                                  <Unlock className="h-4 w-4" />
                                ) : (
                                  <Lock className="h-4 w-4" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {card.isBlocked
                                ? "Desbloquear cartão"
                                : "Bloquear cartão"}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </div>

                    {showCardDetails[card.id] && (
                      <div className="mb-4 space-y-2 rounded-md bg-muted p-3">
                        <div className="flex justify-between">
                          <span className="text-sm font-medium">Número:</span>
                          <span className="text-sm">{card.cardNumber}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm font-medium">Validade:</span>
                          <span className="text-sm">{card.expiryDate}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm font-medium">CVV:</span>
                          <span className="text-sm">{card.cvv}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm font-medium">Tipo:</span>
                          <span className="text-sm">
                            {card.isVirtual ? "Virtual" : "Físico"}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-sm font-medium">
                            Contactless:
                          </span>
                          <span className="text-sm">
                            {card.isContactless ? "Sim" : "Não"}
                          </span>
                        </div>
                      </div>
                    )}

                    {card.isBlocked && (
                      <div className="mb-4 flex items-center rounded-md bg-destructive/10 p-2 text-destructive">
                        <AlertCircle className="mr-2 h-4 w-4" />
                        <span className="text-sm">
                          Este cartão está bloqueado
                        </span>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-sm font-medium">Limite utilizado</p>
                        <p className="text-sm font-medium">
                          {Math.round(
                            (card.usedLimit / card.availableLimit) * 100,
                          )}
                          %
                        </p>
                      </div>
                      <Progress
                        value={(card.usedLimit / card.availableLimit) * 100}
                        className="h-2"
                      />
                      <div className="flex items-center justify-between mt-1">
                        <p className="text-sm text-muted-foreground">
                          R${" "}
                          {card.usedLimit.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          R${" "}
                          {card.availableLimit.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex justify-between">
                      <div>
                        <p className="text-sm font-medium">
                          Próximo vencimento
                        </p>
                        <p className="text-sm">
                          {new Date(card.dueDate).toLocaleDateString("pt-BR")}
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
                            <DialogTitle>Fatura {card.bankName}</DialogTitle>
                            <DialogDescription>
                              Detalhes da fatura com vencimento em{" "}
                              {new Date(card.dueDate).toLocaleDateString(
                                "pt-BR",
                              )}
                            </DialogDescription>
                          </DialogHeader>
                          <div className="py-4">
                            <div className="rounded-lg border p-4">
                              <div className="flex justify-between mb-2">
                                <span className="font-medium">
                                  Valor total:
                                </span>
                                <span className="font-medium">
                                  R${" "}
                                  {card.usedLimit.toLocaleString("pt-BR", {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                              </div>
                              <div className="flex justify-between mb-2">
                                <span className="text-sm">Vencimento:</span>
                                <span className="text-sm">
                                  {new Date(card.dueDate).toLocaleDateString(
                                    "pt-BR",
                                  )}
                                </span>
                              </div>
                              <div className="flex justify-between mb-2">
                                <span className="text-sm">
                                  Pagamento mínimo:
                                </span>
                                <span className="text-sm">
                                  R${" "}
                                  {(card.usedLimit * 0.15).toLocaleString(
                                    "pt-BR",
                                    { minimumFractionDigits: 2 },
                                  )}
                                </span>
                              </div>
                              <div className="mt-4">
                                <Button className="w-full">Pagar fatura</Button>
                              </div>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>
          {cards.map((card) => (
            <TabsContent key={card.id} value={card.id}>
              <div className="space-y-4">
                <div
                  className={`rounded-lg border p-6 ${card.isBlocked ? "bg-muted/50" : ""}`}
                >
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <p className="text-xl font-bold">{card.cardType}</p>
                      <p className="text-sm text-muted-foreground">
                        {card.cardNumber}
                      </p>
                    </div>
                    <div
                      className="rounded-full p-3"
                      style={{ backgroundColor: card.color }}
                    >
                      <CreditCard className="h-6 w-6 text-white" />
                    </div>
                  </div>

                  <div className="grid gap-6 md:grid-cols-2">
                    <div>
                      <div className="mb-4">
                        <Button
                          variant={
                            showCardDetails[card.id] ? "default" : "outline"
                          }
                          className="mr-2"
                          onClick={() => toggleCardVisibility(card.id)}
                        >
                          {showCardDetails[card.id] ? (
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
                        <Button
                          variant={card.isBlocked ? "default" : "outline"}
                          onClick={() => toggleCardBlock(card.id)}
                        >
                          {card.isBlocked ? (
                            <>
                              <Unlock className="mr-2 h-4 w-4" />
                              Desbloquear
                            </>
                          ) : (
                            <>
                              <Lock className="mr-2 h-4 w-4" />
                              Bloquear
                            </>
                          )}
                        </Button>
                      </div>

                      {showCardDetails[card.id] && (
                        <div className="mb-4 space-y-2 rounded-md bg-muted p-3">
                          <div className="flex justify-between">
                            <span className="text-sm font-medium">Número:</span>
                            <span className="text-sm">{card.cardNumber}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-sm font-medium">
                              Validade:
                            </span>
                            <span className="text-sm">{card.expiryDate}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-sm font-medium">CVV:</span>
                            <span className="text-sm">{card.cvv}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-sm font-medium">Tipo:</span>
                            <span className="text-sm">
                              {card.isVirtual ? "Virtual" : "Físico"}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-sm font-medium">
                              Contactless:
                            </span>
                            <span className="text-sm">
                              {card.isContactless ? "Sim" : "Não"}
                            </span>
                          </div>
                        </div>
                      )}

                      {card.isBlocked && (
                        <div className="mb-4 flex items-center rounded-md bg-destructive/10 p-2 text-destructive">
                          <AlertCircle className="mr-2 h-4 w-4" />
                          <span className="text-sm">
                            Este cartão está bloqueado
                          </span>
                        </div>
                      )}
                    </div>

                    <div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-sm font-medium">
                            Limite utilizado
                          </p>
                          <p className="text-sm font-medium">
                            {Math.round(
                              (card.usedLimit / card.availableLimit) * 100,
                            )}
                            %
                          </p>
                        </div>
                        <Progress
                          value={(card.usedLimit / card.availableLimit) * 100}
                          className="h-2"
                        />
                        <div className="flex items-center justify-between mt-1">
                          <p className="text-sm text-muted-foreground">
                            R${" "}
                            {card.usedLimit.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                            })}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            R${" "}
                            {card.availableLimit.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                            })}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4">
                        <p className="text-sm font-medium">
                          Próximo vencimento
                        </p>
                        <p className="text-sm">
                          {new Date(card.dueDate).toLocaleDateString("pt-BR")}
                        </p>
                      </div>

                      <div className="mt-4">
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button>Ver fatura</Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-[425px]">
                            <DialogHeader>
                              <DialogTitle>Fatura {card.bankName}</DialogTitle>
                              <DialogDescription>
                                Detalhes da fatura com vencimento em{" "}
                                {new Date(card.dueDate).toLocaleDateString(
                                  "pt-BR",
                                )}
                              </DialogDescription>
                            </DialogHeader>
                            <div className="py-4">
                              <div className="rounded-lg border p-4">
                                <div className="flex justify-between mb-2">
                                  <span className="font-medium">
                                    Valor total:
                                  </span>
                                  <span className="font-medium">
                                    R${" "}
                                    {card.usedLimit.toLocaleString("pt-BR", {
                                      minimumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                                <div className="flex justify-between mb-2">
                                  <span className="text-sm">Vencimento:</span>
                                  <span className="text-sm">
                                    {new Date(card.dueDate).toLocaleDateString(
                                      "pt-BR",
                                    )}
                                  </span>
                                </div>
                                <div className="flex justify-between mb-2">
                                  <span className="text-sm">
                                    Pagamento mínimo:
                                  </span>
                                  <span className="text-sm">
                                    R${" "}
                                    {(card.usedLimit * 0.15).toLocaleString(
                                      "pt-BR",
                                      { minimumFractionDigits: 2 },
                                    )}
                                  </span>
                                </div>
                                <div className="mt-4">
                                  <Button className="w-full">
                                    Pagar fatura
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </DialogContent>
                        </Dialog>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}
