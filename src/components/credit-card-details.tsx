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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Search,
  ShoppingBag,
  Coffee,
  Home,
  Car,
  Utensils,
  Smartphone,
  PlusCircle,
  Wallet,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
    cardNumber: "4539 **** **** 1234",
    color: "#0070af",
  },
  {
    id: "2",
    bankName: "Nubank",
    cardType: "Mastercard Gold",
    cardNumber: "5200 **** **** 5678",
    color: "#820ad1",
  },
  {
    id: "3",
    bankName: "Itaú",
    cardType: "Visa Infinite",
    cardNumber: "4929 **** **** 9012",
    color: "#ec7000",
  },
];

const transactions = [
  {
    id: "1",
    cardId: "1",
    description: "Supermercado Extra",
    category: "Mercado",
    amount: 352.47,
    date: "2023-07-28",
    icon: ShoppingBag,
  },
  {
    id: "2",
    cardId: "1",
    description: "Posto Ipiranga",
    category: "Transporte",
    amount: 150.0,
    date: "2023-07-27",
    icon: Car,
  },
  {
    id: "3",
    cardId: "2",
    description: "Netflix",
    category: "Entretenimento",
    amount: 39.9,
    date: "2023-07-26",
    icon: Smartphone,
  },
  {
    id: "4",
    cardId: "2",
    description: "Starbucks",
    category: "Alimentação",
    amount: 22.5,
    date: "2023-07-25",
    icon: Coffee,
  },
  {
    id: "5",
    cardId: "3",
    description: "Aluguel",
    category: "Moradia",
    amount: 1500.0,
    date: "2023-07-24",
    icon: Home,
  },
  {
    id: "6",
    cardId: "3",
    description: "Restaurante Sabor Brasil",
    category: "Alimentação",
    amount: 142.7,
    date: "2023-07-23",
    icon: Utensils,
  },
];

export function CreditCardDetails() {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const getCardTransactions = (cardId: string) => {
    return transactions
      .filter((t) => t.cardId === cardId)
      .filter((t) =>
        searchTerm
          ? t.description.toLowerCase().includes(searchTerm.toLowerCase())
          : true,
      )
      .filter((t) =>
        selectedCategory ? t.category === selectedCategory : true,
      );
  };

  const getAllTransactions = () => {
    return transactions
      .filter((t) =>
        searchTerm
          ? t.description.toLowerCase().includes(searchTerm.toLowerCase())
          : true,
      )
      .filter((t) =>
        selectedCategory ? t.category === selectedCategory : true,
      );
  };

  const getCardById = (cardId: string) => {
    return creditCards.find((card) => card.id === cardId);
  };

  const categories = Array.from(new Set(transactions.map((t) => t.category)));

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Transações do Cartão</CardTitle>
            <CardDescription>Acompanhe seus gastos recentes</CardDescription>
          </div>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <PlusCircle className="mr-2 h-4 w-4" />
                Novo cartão
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Adicionar novo cartão</DialogTitle>
                <DialogDescription>
                  Adicione um novo cartão de crédito à sua conta
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="bank">Banco</Label>
                  <Select>
                    <SelectTrigger id="bank">
                      <SelectValue placeholder="Selecione o banco" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bb">Banco do Brasil</SelectItem>
                      <SelectItem value="nubank">Nubank</SelectItem>
                      <SelectItem value="itau">Itaú</SelectItem>
                      <SelectItem value="santander">Santander</SelectItem>
                      <SelectItem value="bradesco">Bradesco</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="cardNumber">Número do cartão</Label>
                  <Input id="cardNumber" placeholder="0000 0000 0000 0000" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="expiry">Validade</Label>
                    <Input id="expiry" placeholder="MM/AA" />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="cvv">CVV</Label>
                    <Input id="cvv" placeholder="123" />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="cardName">Nome no cartão</Label>
                  <Input id="cardName" placeholder="NOME COMO ESTÁ NO CARTÃO" />
                </div>
              </div>
              <div className="flex justify-end">
                <Button>Adicionar cartão</Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all">
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todos</TabsTrigger>
            {creditCards.map((card) => (
              <TabsTrigger key={card.id} value={card.id}>
                {card.bankName}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="mb-4 flex flex-col gap-4 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar transações..."
                className="pl-8"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <Select
              value={selectedCategory || ""}
              onValueChange={(value) => setSelectedCategory(value || null)}
            >
              <SelectTrigger className="w-full sm:w-[180px]">
                <SelectValue placeholder="Categoria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas categorias</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category} value={category}>
                    {category}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <TabsContent value="all">
            <div className="space-y-4">
              {getAllTransactions().length > 0 ? (
                getAllTransactions().map((transaction) => {
                  const card = getCardById(transaction.cardId);
                  return (
                    <div
                      key={transaction.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div className="flex items-center space-x-4">
                        <div
                          className="rounded-full p-2"
                          style={{ backgroundColor: card?.color || "#666" }}
                        >
                          <transaction.icon className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <p className="font-medium">
                            {transaction.description}
                          </p>
                          <div className="flex items-center">
                            <p className="text-sm text-muted-foreground">
                              {transaction.category}
                            </p>
                            <div className="mx-2 h-1 w-1 rounded-full bg-muted-foreground"></div>
                            <p className="text-sm text-muted-foreground">
                              {new Date(transaction.date).toLocaleDateString(
                                "pt-BR",
                              )}
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center space-x-4">
                        <div className="text-right">
                          <p className="font-medium">
                            R${" "}
                            {transaction.amount.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                            })}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {card?.cardType}
                          </p>
                        </div>
                        <div
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: card?.color || "#666" }}
                        ></div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed p-8 text-center">
                  <Wallet className="mb-2 h-10 w-10 text-muted-foreground" />
                  <h3 className="mb-1 text-lg font-medium">
                    Nenhuma transação encontrada
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Não encontramos transações com os filtros selecionados.
                  </p>
                </div>
              )}
            </div>
          </TabsContent>

          {creditCards.map((card) => (
            <TabsContent key={card.id} value={card.id}>
              <div className="space-y-4">
                {getCardTransactions(card.id).length > 0 ? (
                  getCardTransactions(card.id).map((transaction) => (
                    <div
                      key={transaction.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div className="flex items-center space-x-4">
                        <div
                          className="rounded-full p-2"
                          style={{ backgroundColor: card.color }}
                        >
                          <transaction.icon className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <p className="font-medium">
                            {transaction.description}
                          </p>
                          <div className="flex items-center">
                            <p className="text-sm text-muted-foreground">
                              {transaction.category}
                            </p>
                            <div className="mx-2 h-1 w-1 rounded-full bg-muted-foreground"></div>
                            <p className="text-sm text-muted-foreground">
                              {new Date(transaction.date).toLocaleDateString(
                                "pt-BR",
                              )}
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">
                          R${" "}
                          {transaction.amount.toLocaleString("pt-BR", {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed p-8 text-center">
                    <Wallet className="mb-2 h-10 w-10 text-muted-foreground" />
                    <h3 className="mb-1 text-lg font-medium">
                      Nenhuma transação encontrada
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      Não encontramos transações com os filtros selecionados.
                    </p>
                  </div>
                )}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}
