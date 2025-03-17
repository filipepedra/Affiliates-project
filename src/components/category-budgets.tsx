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
import { Progress } from "@/components/ui/progress";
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
  Plus,
  AlertTriangle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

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
  Café: Coffee,
};

// Mock data - would come from API in real application
const budgets = [
  {
    id: "1",
    category: "Mercado",
    limit: 1500,
    spent: 1250,
    color: "hsl(var(--chart-1))",
  },
  {
    id: "2",
    category: "Moradia",
    limit: 2500,
    spent: 2450,
    color: "hsl(var(--chart-2))",
  },
  {
    id: "3",
    category: "Transporte",
    limit: 1000,
    spent: 850,
    color: "hsl(var(--chart-3))",
  },
  {
    id: "4",
    category: "Alimentação",
    limit: 800,
    spent: 560,
    color: "hsl(var(--chart-4))",
  },
  {
    id: "5",
    category: "Saúde",
    limit: 1000,
    spent: 720,
    color: "hsl(var(--chart-5))",
  },
];

export function CategoryBudgets() {
  const [budgetsList] = useState(budgets);
  const { toast } = useToast();

  const handleCreateBudget = () => {
    toast({
      title: "Orçamento criado",
      description: "O novo orçamento foi criado com sucesso.",
    });
  };

  const getCategoryIcon = (categoryName: string) => {
    const IconComponent =
      categoryIcons[categoryName as keyof typeof categoryIcons] || ShoppingBag;
    return <IconComponent className="h-4 w-4" />;
  };

  // TODO: fix this
  // const getProgressColor = (spent: number, limit: number) => {
  //   const percentage = (spent / limit) * 100;
  //   if (percentage < 70) return "bg-green-500";
  //   if (percentage < 90) return "bg-yellow-500";
  //   return "bg-red-500";
  // };

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Orçamentos</CardTitle>
          <CardDescription>
            Gerencie seus limites de gastos por categoria
          </CardDescription>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <Plus className="mr-2 h-4 w-4" />
              Novo orçamento
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Criar novo orçamento</DialogTitle>
              <DialogDescription>
                Defina um limite de gastos para uma categoria
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="category">Categoria</Label>
                <Select>
                  <SelectTrigger id="category">
                    <SelectValue placeholder="Selecione uma categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.keys(categoryIcons).map((category) => (
                      <SelectItem key={category} value={category}>
                        <div className="flex items-center">
                          {getCategoryIcon(category)}
                          <span className="ml-2">{category}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="limit">Limite mensal (R$)</Label>
                <Input id="limit" type="number" placeholder="1000" />
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={handleCreateBudget}>Criar orçamento</Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {budgetsList.map((budget) => {
            const percentage = Math.round((budget.spent / budget.limit) * 100);
            const isOverBudget = budget.spent > budget.limit;

            return (
              <div key={budget.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center">
                    <div
                      className="mr-2 flex h-6 w-6 items-center justify-center rounded-full"
                      style={{ backgroundColor: budget.color }}
                    >
                      {getCategoryIcon(budget.category)}
                    </div>
                    <span className="font-medium">{budget.category}</span>
                  </div>
                  <div className="text-right">
                    <div className="flex items-center">
                      <span className="text-sm font-medium">
                        R${" "}
                        {budget.spent.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                      <span className="mx-1 text-sm text-muted-foreground">
                        /
                      </span>
                      <span className="text-sm text-muted-foreground">
                        R${" "}
                        {budget.limit.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                    <span
                      className={`text-xs ${
                        isOverBudget ? "text-red-500" : "text-muted-foreground"
                      }`}
                    >
                      {isOverBudget ? (
                        <span className="flex items-center">
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          Limite excedido
                        </span>
                      ) : (
                        `${percentage}% utilizado`
                      )}
                    </span>
                  </div>
                </div>
                <Progress
                  value={Math.min(percentage, 100)}
                  className="h-2"
                  // TODO: fix this
                  // indicatorClassName={getProgressColor(
                  //   budget.spent,
                  //   budget.limit,
                  // )}
                />
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
