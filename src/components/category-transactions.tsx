"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ShoppingBag,
  Coffee,
  Home,
  Car,
  Utensils,
  Smartphone,
  HeartPulse,
  Shirt,
  GraduationCap,
  Plane,
  Search,
  ArrowUpDown,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// Category icons mapping
const categoryIcons = {
  Mercado: ShoppingBag,
  Alimentação: Utensils,
  Moradia: Home,
  Transporte: Car,
  Entretenimento: Smartphone,
  Saúde: HeartPulse,
  Vestuário: Shirt,
  Educação: GraduationCap,
  Viagem: Plane,
  Café: Coffee,
} as const;

// Mock data - would come from API in real application
const transactions = [
  {
    id: "1",
    description: "Supermercado Extra",
    category: "Mercado",
    amount: 352.47,
    date: "2023-07-28",
    bank: "Banco do Brasil",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "2",
    description: "Aluguel",
    category: "Moradia",
    amount: 1500.0,
    date: "2023-07-27",
    bank: "Itaú",
    paymentMethod: "Débito automático",
  },
  {
    id: "3",
    description: "Posto Ipiranga",
    category: "Transporte",
    amount: 150.0,
    date: "2023-07-26",
    bank: "Banco do Brasil",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "4",
    description: "Restaurante Sabor Brasil",
    category: "Alimentação",
    amount: 142.7,
    date: "2023-07-25",
    bank: "Nubank",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "5",
    description: "Farmácia São Paulo",
    category: "Saúde",
    amount: 87.65,
    date: "2023-07-24",
    bank: "Banco do Brasil",
    paymentMethod: "Cartão de débito",
  },
  {
    id: "6",
    description: "Netflix",
    category: "Entretenimento",
    amount: 39.9,
    date: "2023-07-23",
    bank: "Nubank",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "7",
    description: "Uber",
    category: "Transporte",
    amount: 28.45,
    date: "2023-07-22",
    bank: "Nubank",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "8",
    description: "Starbucks",
    category: "Café",
    amount: 22.5,
    date: "2023-07-21",
    bank: "Nubank",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "9",
    description: "Zara",
    category: "Vestuário",
    amount: 320.0,
    date: "2023-07-20",
    bank: "Itaú",
    paymentMethod: "Cartão de crédito",
  },
  {
    id: "10",
    description: "Curso Online",
    category: "Educação",
    amount: 550.0,
    date: "2023-07-19",
    bank: "Itaú",
    paymentMethod: "Cartão de crédito",
  },
];

export function CategoryTransactions() {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedBank, setSelectedBank] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");

  const categories = Array.from(new Set(transactions.map((t) => t.category)));
  const banks = Array.from(new Set(transactions.map((t) => t.bank)));

  const filteredTransactions = transactions
    .filter((t) =>
      searchTerm
        ? t.description.toLowerCase().includes(searchTerm.toLowerCase())
        : true,
    )
    .filter((t) => (selectedCategory ? t.category === selectedCategory : true))
    .filter((t) => (selectedBank ? t.bank === selectedBank : true))
    .sort((a, b) => {
      if (sortDirection === "asc") {
        return a.amount - b.amount;
      } else {
        return b.amount - a.amount;
      }
    });

  const getCategoryIcon = (categoryName: string) => {
    const IconComponent =
      categoryIcons[categoryName as keyof typeof categoryIcons] || ShoppingBag;
    return <IconComponent className="h-4 w-4" />;
  };

  const getCategoryColor = (categoryName: string) => {
    const categoryIndex = categories.indexOf(categoryName);
    const colors = [
      "hsl(var(--chart-1))",
      "hsl(var(--chart-2))",
      "hsl(var(--chart-3))",
      "hsl(var(--chart-4))",
      "hsl(var(--chart-5))",
      "hsl(var(--chart-6), 70%, 50%)",
      "hsl(var(--chart-7), 70%, 50%)",
      "hsl(var(--chart-8), 70%, 50%)",
    ];
    return colors[categoryIndex % colors.length];
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Transações por Categoria</CardTitle>
        <CardDescription>
          Visualize e filtre suas transações por categoria
        </CardDescription>
      </CardHeader>
      <CardContent>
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
            value={selectedCategory || "all"}
            onValueChange={(value) => setSelectedCategory(value || null)}
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Categoria" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas categorias</SelectItem>
              {categories.map((category) => (
                <SelectItem key={category} value={category}>
                  <div className="flex items-center">
                    {getCategoryIcon(category)}
                    <span className="ml-2">{category}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={selectedBank || "all"}
            onValueChange={(value) => setSelectedBank(value || null)}
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Banco" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos bancos</SelectItem>
              {banks.map((bank) => (
                <SelectItem key={bank} value={bank}>
                  {bank}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="icon"
            onClick={() =>
              setSortDirection(sortDirection === "asc" ? "desc" : "asc")
            }
          >
            <ArrowUpDown className="h-4 w-4" />
          </Button>
        </div>

        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Categoria</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Banco</TableHead>
                <TableHead className="text-right">Valor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredTransactions.length > 0 ? (
                filteredTransactions.map((transaction) => (
                  <TableRow key={transaction.id}>
                    <TableCell>
                      <div className="flex items-center">
                        <div
                          className="mr-2 flex h-6 w-6 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: getCategoryColor(
                              transaction.category,
                            ),
                          }}
                        >
                          {getCategoryIcon(transaction.category)}
                        </div>
                        <span>{transaction.category}</span>
                      </div>
                    </TableCell>
                    <TableCell>{transaction.description}</TableCell>
                    <TableCell>
                      {new Date(transaction.date).toLocaleDateString("pt-BR")}
                    </TableCell>
                    <TableCell>{transaction.bank}</TableCell>
                    <TableCell className="text-right font-medium">
                      R${" "}
                      {transaction.amount.toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                      })}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center">
                    Nenhuma transação encontrada.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
