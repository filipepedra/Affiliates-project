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
import { Button } from "@/components/ui/button";
import {
  Calendar,
  Download,
  CreditCard,
  ArrowDownToLine,
  Receipt,
  Clock,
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

// Mock data - would come from API in real application
const creditCards = [
  {
    id: "1",
    bankName: "Banco do Brasil",
    cardType: "Visa Platinum",
    currentInvoice: {
      amount: 3500,
      dueDate: "2023-08-10",
      closingDate: "2023-08-03",
      status: "open", // open, closed, paid
      minimumPayment: 525,
    },
    previousInvoices: [
      {
        id: "bb-1",
        month: "Julho/2023",
        amount: 3200,
        dueDate: "2023-07-10",
        status: "paid",
      },
      {
        id: "bb-2",
        month: "Junho/2023",
        amount: 2800,
        dueDate: "2023-06-10",
        status: "paid",
      },
    ],
    color: "#0070af",
  },
  {
    id: "2",
    bankName: "Nubank",
    cardType: "Mastercard Gold",
    currentInvoice: {
      amount: 1200,
      dueDate: "2023-08-15",
      closingDate: "2023-08-08",
      status: "open",
      minimumPayment: 180,
    },
    previousInvoices: [
      {
        id: "nu-1",
        month: "Julho/2023",
        amount: 1500,
        dueDate: "2023-07-15",
        status: "paid",
      },
      {
        id: "nu-2",
        month: "Junho/2023",
        amount: 1350,
        dueDate: "2023-06-15",
        status: "paid",
      },
    ],
    color: "#820ad1",
  },
  {
    id: "3",
    bankName: "Itaú",
    cardType: "Visa Infinite",
    currentInvoice: {
      amount: 8700,
      dueDate: "2023-08-05",
      closingDate: "2023-07-28",
      status: "closed",
      minimumPayment: 1305,
    },
    previousInvoices: [
      {
        id: "it-1",
        month: "Julho/2023",
        amount: 7500,
        dueDate: "2023-07-05",
        status: "paid",
      },
      {
        id: "it-2",
        month: "Junho/2023",
        amount: 8200,
        dueDate: "2023-06-05",
        status: "paid",
      },
    ],
    color: "#ec7000",
  },
];

export function CreditCardInvoice() {
  const [selectedTab, setSelectedTab] = useState("all");
  const { toast } = useToast();

  const handlePayInvoice = (cardName: string) => {
    toast({
      title: "Pagamento iniciado",
      description: `O pagamento da fatura do cartão ${cardName} foi iniciado.`,
    });
  };

  const handleDownloadInvoice = (cardName: string, month: string) => {
    toast({
      title: "Fatura baixada",
      description: `A fatura do cartão ${cardName} de ${month} foi baixada.`,
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "open":
        return "text-blue-500";
      case "closed":
        return "text-amber-500";
      case "paid":
        return "text-green-500";
      default:
        return "";
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case "open":
        return "Aberta";
      case "closed":
        return "Fechada";
      case "paid":
        return "Paga";
      default:
        return "";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "open":
        return <Clock className="h-4 w-4" />;
      case "closed":
        return <Receipt className="h-4 w-4" />;
      case "paid":
        return <ArrowDownToLine className="h-4 w-4" />;
      default:
        return null;
    }
  };

  const getDaysUntilDue = (dueDate: string) => {
    const today = new Date();
    const due = new Date(dueDate);
    const diffTime = due.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Faturas</CardTitle>
        <CardDescription>
          Gerencie suas faturas de cartão de crédito
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs
          defaultValue="all"
          value={selectedTab}
          onValueChange={setSelectedTab}
        >
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todos</TabsTrigger>
            {creditCards.map((card) => (
              <TabsTrigger key={card.id} value={card.id}>
                {card.bankName}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="all">
            <div className="space-y-6">
              <h3 className="text-lg font-medium">Faturas atuais</h3>
              <div className="space-y-4">
                {creditCards.map((card) => (
                  <div key={card.id} className="rounded-lg border p-4">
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
                      <div
                        className={`flex items-center space-x-1 ${getStatusColor(card.currentInvoice.status)}`}
                      >
                        {getStatusIcon(card.currentInvoice.status)}
                        <span className="text-sm font-medium">
                          {getStatusText(card.currentInvoice.status)}
                        </span>
                      </div>
                    </div>

                    <div className="mb-4">
                      <div className="flex justify-between mb-1">
                        <span className="text-sm">Valor da fatura</span>
                        <span className="text-sm font-medium">
                          R${" "}
                          {card.currentInvoice.amount.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                      <div className="flex justify-between mb-1">
                        <span className="text-sm">Vencimento</span>
                        <span className="text-sm">
                          {new Date(
                            card.currentInvoice.dueDate,
                          ).toLocaleDateString("pt-BR")}
                          {card.currentInvoice.status === "open" &&
                            getDaysUntilDue(card.currentInvoice.dueDate) >
                              0 && (
                              <span className="ml-2 text-xs text-muted-foreground">
                                (em{" "}
                                {getDaysUntilDue(card.currentInvoice.dueDate)}{" "}
                                dias)
                              </span>
                            )}
                        </span>
                      </div>
                      <div className="flex justify-between mb-1">
                        <span className="text-sm">Fechamento</span>
                        <span className="text-sm">
                          {new Date(
                            card.currentInvoice.closingDate,
                          ).toLocaleDateString("pt-BR")}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm">Pagamento mínimo</span>
                        <span className="text-sm">
                          R${" "}
                          {card.currentInvoice.minimumPayment.toLocaleString(
                            "pt-BR",
                            { minimumFractionDigits: 2 },
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-between">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleDownloadInvoice(card.bankName, "Agosto/2023")
                        }
                      >
                        <Download className="mr-2 h-4 w-4" />
                        Baixar fatura
                      </Button>

                      {card.currentInvoice.status !== "paid" && (
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button size="sm">Pagar fatura</Button>
                          </DialogTrigger>
                          <DialogContent>
                            <DialogHeader>
                              <DialogTitle>Pagar fatura</DialogTitle>
                              <DialogDescription>
                                Escolha como deseja pagar a fatura do cartão{" "}
                                {card.bankName}
                              </DialogDescription>
                            </DialogHeader>
                            <div className="py-4">
                              <div className="rounded-lg border p-4 mb-4">
                                <div className="flex justify-between mb-2">
                                  <span className="font-medium">
                                    Valor total:
                                  </span>
                                  <span className="font-medium">
                                    R${" "}
                                    {card.currentInvoice.amount.toLocaleString(
                                      "pt-BR",
                                      { minimumFractionDigits: 2 },
                                    )}
                                  </span>
                                </div>
                                <div className="flex justify-between mb-2">
                                  <span className="text-sm">Vencimento:</span>
                                  <span className="text-sm">
                                    {new Date(
                                      card.currentInvoice.dueDate,
                                    ).toLocaleDateString("pt-BR")}
                                  </span>
                                </div>
                                <div className="flex justify-between mb-2">
                                  <span className="text-sm">
                                    Pagamento mínimo:
                                  </span>
                                  <span className="text-sm">
                                    R${" "}
                                    {card.currentInvoice.minimumPayment.toLocaleString(
                                      "pt-BR",
                                      {
                                        minimumFractionDigits: 2,
                                      },
                                    )}
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-2">
                                <Button
                                  className="w-full justify-between"
                                  onClick={() =>
                                    handlePayInvoice(card.bankName)
                                  }
                                >
                                  <span>Pagar valor total</span>
                                  <span>
                                    R${" "}
                                    {card.currentInvoice.amount.toLocaleString(
                                      "pt-BR",
                                      { minimumFractionDigits: 2 },
                                    )}
                                  </span>
                                </Button>
                                <Button
                                  variant="outline"
                                  className="w-full justify-between"
                                  onClick={() =>
                                    handlePayInvoice(card.bankName)
                                  }
                                >
                                  <span>Pagar valor mínimo</span>
                                  <span>
                                    R${" "}
                                    {card.currentInvoice.minimumPayment.toLocaleString(
                                      "pt-BR",
                                      {
                                        minimumFractionDigits: 2,
                                      },
                                    )}
                                  </span>
                                </Button>
                                <Button
                                  variant="outline"
                                  className="w-full"
                                  onClick={() =>
                                    handlePayInvoice(card.bankName)
                                  }
                                >
                                  Pagar outro valor
                                </Button>
                              </div>
                            </div>
                          </DialogContent>
                        </Dialog>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <h3 className="text-lg font-medium mt-6">Faturas anteriores</h3>
              <div className="space-y-4">
                {creditCards.flatMap((card) =>
                  card.previousInvoices.map((invoice) => (
                    <div
                      key={invoice.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div className="flex items-center space-x-4">
                        <div
                          className="rounded-full p-2"
                          style={{ backgroundColor: card.color }}
                        >
                          <Calendar className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <p className="font-medium">
                            {card.bankName} - {invoice.month}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Vencimento:{" "}
                            {new Date(invoice.dueDate).toLocaleDateString(
                              "pt-BR",
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-4">
                        <div className="text-right">
                          <p className="font-medium">
                            R${" "}
                            {invoice.amount.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                            })}
                          </p>
                          <p
                            className={`text-xs ${getStatusColor(invoice.status)}`}
                          >
                            {getStatusText(invoice.status)}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            handleDownloadInvoice(card.bankName, invoice.month)
                          }
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )),
                )}
              </div>
            </div>
          </TabsContent>

          {creditCards.map((card) => (
            <TabsContent key={card.id} value={card.id}>
              <div className="space-y-6">
                <div className="rounded-lg border p-6">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h3 className="text-xl font-bold">Fatura atual</h3>
                      <p className="text-sm text-muted-foreground">
                        {card.cardType}
                      </p>
                    </div>
                    <div
                      className={`flex items-center space-x-1 ${getStatusColor(card.currentInvoice.status)}`}
                    >
                      {getStatusIcon(card.currentInvoice.status)}
                      <span className="font-medium">
                        {getStatusText(card.currentInvoice.status)}
                      </span>
                    </div>
                  </div>

                  <div className="mb-6">
                    <div className="flex justify-between mb-2">
                      <span className="text-lg font-medium">
                        Valor da fatura
                      </span>
                      <span className="text-2xl font-bold">
                        R${" "}
                        {card.currentInvoice.amount.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                    </div>

                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="rounded-md bg-muted p-3">
                        <p className="text-sm font-medium">Vencimento</p>
                        <p className="text-lg">
                          {new Date(
                            card.currentInvoice.dueDate,
                          ).toLocaleDateString("pt-BR")}
                        </p>
                        {card.currentInvoice.status === "open" &&
                          getDaysUntilDue(card.currentInvoice.dueDate) > 0 && (
                            <p className="text-xs text-muted-foreground">
                              Faltam{" "}
                              {getDaysUntilDue(card.currentInvoice.dueDate)}{" "}
                              dias
                            </p>
                          )}
                      </div>

                      <div className="rounded-md bg-muted p-3">
                        <p className="text-sm font-medium">Fechamento</p>
                        <p className="text-lg">
                          {new Date(
                            card.currentInvoice.closingDate,
                          ).toLocaleDateString("pt-BR")}
                        </p>
                      </div>

                      <div className="rounded-md bg-muted p-3">
                        <p className="text-sm font-medium">Pagamento mínimo</p>
                        <p className="text-lg">
                          R${" "}
                          {card.currentInvoice.minimumPayment.toLocaleString(
                            "pt-BR",
                            { minimumFractionDigits: 2 },
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col space-y-2 sm:flex-row sm:space-x-2 sm:space-y-0">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() =>
                        handleDownloadInvoice(card.bankName, "Agosto/2023")
                      }
                    >
                      <Download className="mr-2 h-4 w-4" />
                      Baixar fatura
                    </Button>

                    {card.currentInvoice.status !== "paid" && (
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button className="flex-1">Pagar fatura</Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Pagar fatura</DialogTitle>
                            <DialogDescription>
                              Escolha como deseja pagar a fatura do cartão{" "}
                              {card.bankName}
                            </DialogDescription>
                          </DialogHeader>
                          <div className="py-4">
                            <div className="rounded-lg border p-4 mb-4">
                              <div className="flex justify-between mb-2">
                                <span className="font-medium">
                                  Valor total:
                                </span>
                                <span className="font-medium">
                                  R${" "}
                                  {card.currentInvoice.amount.toLocaleString(
                                    "pt-BR",
                                    { minimumFractionDigits: 2 },
                                  )}
                                </span>
                              </div>
                              <div className="flex justify-between mb-2">
                                <span className="text-sm">Vencimento:</span>
                                <span className="text-sm">
                                  {new Date(
                                    card.currentInvoice.dueDate,
                                  ).toLocaleDateString("pt-BR")}
                                </span>
                              </div>
                              <div className="flex justify-between mb-2">
                                <span className="text-sm">
                                  Pagamento mínimo:
                                </span>
                                <span className="text-sm">
                                  R${" "}
                                  {card.currentInvoice.minimumPayment.toLocaleString(
                                    "pt-BR",
                                    {
                                      minimumFractionDigits: 2,
                                    },
                                  )}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <Button
                                className="w-full justify-between"
                                onClick={() => handlePayInvoice(card.bankName)}
                              >
                                <span>Pagar valor total</span>
                                <span>
                                  R${" "}
                                  {card.currentInvoice.amount.toLocaleString(
                                    "pt-BR",
                                    { minimumFractionDigits: 2 },
                                  )}
                                </span>
                              </Button>
                              <Button
                                variant="outline"
                                className="w-full justify-between"
                                onClick={() => handlePayInvoice(card.bankName)}
                              >
                                <span>Pagar valor mínimo</span>
                                <span>
                                  R${" "}
                                  {card.currentInvoice.minimumPayment.toLocaleString(
                                    "pt-BR",
                                    {
                                      minimumFractionDigits: 2,
                                    },
                                  )}
                                </span>
                              </Button>
                              <Button
                                variant="outline"
                                className="w-full"
                                onClick={() => handlePayInvoice(card.bankName)}
                              >
                                Pagar outro valor
                              </Button>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>
                    )}
                  </div>
                </div>

                <h3 className="text-lg font-medium mt-6">Faturas anteriores</h3>
                <div className="space-y-4">
                  {card.previousInvoices.map((invoice) => (
                    <div
                      key={invoice.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div className="flex items-center space-x-4">
                        <div
                          className="rounded-full p-2"
                          style={{ backgroundColor: card.color }}
                        >
                          <Calendar className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <p className="font-medium">{invoice.month}</p>
                          <p className="text-sm text-muted-foreground">
                            Vencimento:{" "}
                            {new Date(invoice.dueDate).toLocaleDateString(
                              "pt-BR",
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-4">
                        <div className="text-right">
                          <p className="font-medium">
                            R${" "}
                            {invoice.amount.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                            })}
                          </p>
                          <p
                            className={`text-xs ${getStatusColor(invoice.status)}`}
                          >
                            {getStatusText(invoice.status)}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            handleDownloadInvoice(card.bankName, invoice.month)
                          }
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}
