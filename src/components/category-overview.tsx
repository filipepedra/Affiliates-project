"use client";

import { DialogTrigger } from "@/components/ui/dialog";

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
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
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
  Plus,
  PencilLine,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
  Viagem: Plane,
  Café: Coffee,
};

// Mock data - would come from API in real application
const categoryData = [
  { name: "Mercado", value: 1250, color: "hsl(var(--chart-1))" },
  { name: "Moradia", value: 2450, color: "hsl(var(--chart-2))" },
  { name: "Transporte", value: 850, color: "hsl(var(--chart-3))" },
  { name: "Alimentação", value: 560, color: "hsl(var(--chart-4))" },
  { name: "Saúde", value: 720, color: "hsl(var(--chart-5))" },
  {
    name: "Entretenimento",
    value: 480,
    color: "hsl(var(--chart-6), 70%, 50%)",
  },
  { name: "Vestuário", value: 320, color: "hsl(var(--chart-7), 70%, 50%)" },
  { name: "Educação", value: 550, color: "hsl(var(--chart-8), 70%, 50%)" },
];

const bankCategories = {
  bb: [
    { name: "Mercado", value: 450, color: "hsl(var(--chart-1))" },
    { name: "Moradia", value: 1200, color: "hsl(var(--chart-2))" },
    { name: "Transporte", value: 350, color: "hsl(var(--chart-3))" },
    { name: "Alimentação", value: 180, color: "hsl(var(--chart-4))" },
    { name: "Saúde", value: 220, color: "hsl(var(--chart-5))" },
  ],
  nubank: [
    { name: "Mercado", value: 550, color: "hsl(var(--chart-1))" },
    { name: "Moradia", value: 450, color: "hsl(var(--chart-2))" },
    { name: "Transporte", value: 250, color: "hsl(var(--chart-3))" },
    { name: "Alimentação", value: 380, color: "hsl(var(--chart-4))" },
    {
      name: "Entretenimento",
      value: 300,
      color: "hsl(var(--chart-6), 70%, 50%)",
    },
  ],
  itau: [
    { name: "Mercado", value: 250, color: "hsl(var(--chart-1))" },
    { name: "Moradia", value: 800, color: "hsl(var(--chart-2))" },
    { name: "Transporte", value: 250, color: "hsl(var(--chart-3))" },
    { name: "Vestuário", value: 320, color: "hsl(var(--chart-7), 70%, 50%)" },
    { name: "Educação", value: 550, color: "hsl(var(--chart-8), 70%, 50%)" },
  ],
};

export function CategoryOverview() {
  const [viewType, setViewType] = useState("pie");
  const [selectedPeriod, setSelectedPeriod] = useState("month");
  const { toast } = useToast();

  const totalSpending = categoryData.reduce(
    (sum, category) => sum + category.value,
    0,
  );

  const handleCreateCategory = () => {
    toast({
      title: "Categoria criada",
      description: "A nova categoria foi criada com sucesso.",
    });
  };

  const getCategoryIcon = (categoryName: string) => {
    const IconComponent =
      categoryIcons[categoryName as keyof typeof categoryIcons] || ShoppingBag;
    return <IconComponent className="h-4 w-4" />;
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Visão Geral de Categorias</CardTitle>
          <CardDescription>
            Análise dos seus gastos por categoria
          </CardDescription>
        </div>
        <div className="flex items-center space-x-2">
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="w-[130px]">
              <SelectValue placeholder="Período" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="month">Este mês</SelectItem>
              <SelectItem value="quarter">Este trimestre</SelectItem>
              <SelectItem value="year">Este ano</SelectItem>
            </SelectContent>
          </Select>

          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <Plus className="mr-2 h-4 w-4" />
                Nova categoria
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Criar nova categoria</DialogTitle>
                <DialogDescription>
                  Adicione uma nova categoria para classificar suas transações
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="name">Nome da categoria</Label>
                  <Input id="name" placeholder="Ex: Restaurantes" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="icon">Ícone</Label>
                  <Select>
                    <SelectTrigger id="icon">
                      <SelectValue placeholder="Selecione um ícone" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="shopping">
                        <div className="flex items-center">
                          <ShoppingBag className="mr-2 h-4 w-4" />
                          <span>Compras</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="food">
                        <div className="flex items-center">
                          <Utensils className="mr-2 h-4 w-4" />
                          <span>Alimentação</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="home">
                        <div className="flex items-center">
                          <Home className="mr-2 h-4 w-4" />
                          <span>Casa</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="transport">
                        <div className="flex items-center">
                          <Car className="mr-2 h-4 w-4" />
                          <span>Transporte</span>
                        </div>
                      </SelectItem>
                      <SelectItem value="health">
                        <div className="flex items-center">
                          <HeartPulse className="mr-2 h-4 w-4" />
                          <span>Saúde</span>
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="color">Cor</Label>
                  <div className="flex space-x-2">
                    {[
                      "#0070af",
                      "#820ad1",
                      "#ec7000",
                      "#00875f",
                      "#d92d20",
                      "#6941c6",
                    ].map((color) => (
                      <div
                        key={color}
                        className="h-8 w-8 cursor-pointer rounded-full border-2 border-transparent hover:border-primary"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <Button onClick={handleCreateCategory}>Criar categoria</Button>
              </div>
            </DialogContent>
          </Dialog>

          <div className="border rounded-md p-1">
            <Button
              variant={viewType === "pie" ? "default" : "ghost"}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setViewType("pie")}
            >
              <span className="sr-only">Gráfico de pizza</span>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M21.21 15.89A10 10 0 1 1 8 2.83"></path>
                <path d="M22 12A10 10 0 0 0 12 2v10z"></path>
              </svg>
            </Button>
            <Button
              variant={viewType === "bar" ? "default" : "ghost"}
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setViewType("bar")}
            >
              <span className="sr-only">Gráfico de barras</span>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <rect x="18" y="3" width="4" height="18"></rect>
                <rect x="10" y="8" width="4" height="13"></rect>
                <rect x="2" y="13" width="4" height="8"></rect>
              </svg>
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all">
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todos</TabsTrigger>
            <TabsTrigger value="bb">Banco do Brasil</TabsTrigger>
            <TabsTrigger value="nubank">Nubank</TabsTrigger>
            <TabsTrigger value="itau">Itaú</TabsTrigger>
          </TabsList>

          <TabsContent value="all">
            <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
              <div className="h-[350px]">
                {viewType === "pie" ? (
                  <ChartContainer
                    config={categoryData.reduce(
                      (
                        acc: {
                          [key: string]: { label: string; color: string };
                        },
                        category,
                      ) => {
                        acc[category.name] = {
                          label: category.name,
                          color: category.color,
                        };
                        return acc;
                      },
                      {},
                    )}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryData}
                          cx="50%"
                          cy="50%"
                          labelLine={false}
                          outerRadius={120}
                          fill="#8884d8"
                          dataKey="value"
                        >
                          {categoryData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltipContent />} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                ) : (
                  <ChartContainer
                    config={categoryData.reduce(
                      (
                        acc: {
                          [key: string]: { label: string; color: string };
                        },
                        category,
                      ) => {
                        acc[category.name] = {
                          label: category.name,
                          color: category.color,
                        };
                        return acc;
                      },
                      {},
                    )}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={categoryData}
                        layout="vertical"
                        margin={{ top: 5, right: 30, left: 80, bottom: 5 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          horizontal={false}
                        />
                        <XAxis type="number" />
                        <YAxis
                          type="category"
                          dataKey="name"
                          tick={{ fontSize: 12 }}
                        />
                        <Tooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="value">
                          {categoryData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                )}
              </div>

              <div>
                <h3 className="mb-4 text-lg font-medium">
                  Detalhamento de Gastos
                </h3>
                <div className="space-y-4">
                  {categoryData
                    .sort((a, b) => b.value - a.value)
                    .map((category) => (
                      <div
                        key={category.name}
                        className="flex items-center justify-between"
                      >
                        <div className="flex items-center">
                          <div
                            className="mr-3 flex h-8 w-8 items-center justify-center rounded-full"
                            style={{ backgroundColor: category.color }}
                          >
                            {getCategoryIcon(category.name)}
                          </div>
                          <div>
                            <p className="font-medium">{category.name}</p>
                            <p className="text-sm text-muted-foreground">
                              {Math.round(
                                (category.value / totalSpending) * 100,
                              )}
                              % do total
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="font-medium">
                            R${" "}
                            {category.value.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                            })}
                          </p>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2"
                          >
                            <PencilLine className="mr-1 h-3 w-3" />
                            <span className="text-xs">Editar</span>
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </TabsContent>

          {Object.entries(bankCategories).map(([bankId, categories]) => (
            <TabsContent key={bankId} value={bankId}>
              <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
                <div className="h-[350px]">
                  {viewType === "pie" ? (
                    <ChartContainer
                      config={categories.reduce(
                        (
                          acc: {
                            [key: string]: { label: string; color: string };
                          },
                          category,
                        ) => {
                          acc[category.name] = {
                            label: category.name,
                            color: category.color,
                          };
                          return acc;
                        },
                        {},
                      )}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={categories}
                            cx="50%"
                            cy="50%"
                            labelLine={false}
                            outerRadius={120}
                            fill="#8884d8"
                            dataKey="value"
                          >
                            {categories.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip content={<ChartTooltipContent />} />
                          <Legend />
                        </PieChart>
                      </ResponsiveContainer>
                    </ChartContainer>
                  ) : (
                    <ChartContainer
                      config={categories.reduce(
                        (
                          acc: {
                            [key: string]: { label: string; color: string };
                          },
                          category,
                        ) => {
                          acc[category.name] = {
                            label: category.name,
                            color: category.color,
                          };
                          return acc;
                        },
                        {},
                      )}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={categories}
                          layout="vertical"
                          margin={{ top: 5, right: 30, left: 80, bottom: 5 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            horizontal={false}
                          />
                          <XAxis type="number" />
                          <YAxis
                            type="category"
                            dataKey="name"
                            tick={{ fontSize: 12 }}
                          />
                          <Tooltip content={<ChartTooltipContent />} />
                          <Bar dataKey="value">
                            {categories.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </ChartContainer>
                  )}
                </div>

                <div>
                  <h3 className="mb-4 text-lg font-medium">
                    Detalhamento de Gastos
                  </h3>
                  <div className="space-y-4">
                    {categories
                      .sort((a, b) => b.value - a.value)
                      .map((category) => {
                        const bankTotal = categories.reduce(
                          (sum, cat) => sum + cat.value,
                          0,
                        );
                        return (
                          <div
                            key={category.name}
                            className="flex items-center justify-between"
                          >
                            <div className="flex items-center">
                              <div
                                className="mr-3 flex h-8 w-8 items-center justify-center rounded-full"
                                style={{ backgroundColor: category.color }}
                              >
                                {getCategoryIcon(category.name)}
                              </div>
                              <div>
                                <p className="font-medium">{category.name}</p>
                                <p className="text-sm text-muted-foreground">
                                  {Math.round(
                                    (category.value / bankTotal) * 100,
                                  )}
                                  % do total
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="font-medium">
                                R${" "}
                                {category.value.toLocaleString("pt-BR", {
                                  minimumFractionDigits: 2,
                                })}
                              </p>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 px-2"
                              >
                                <PencilLine className="mr-1 h-3 w-3" />
                                <span className="text-xs">Editar</span>
                              </Button>
                            </div>
                          </div>
                        );
                      })}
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
