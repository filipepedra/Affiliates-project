"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  Tooltip,
} from "recharts";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";

// Mock data - would come from API in real application
const spendingCategories = [
  { name: "Restaurantes e bares", value: 1250, color: "hsl(var(--chart-1))" },
  { name: "Moradia", value: 2450, color: "hsl(var(--chart-2))" },
  { name: "Transporte", value: 850, color: "hsl(var(--chart-3))" },
  { name: "Lazer", value: 560, color: "hsl(var(--chart-4))" },
  { name: "Saúde", value: 720, color: "hsl(var(--chart-5))" },
];

const bankCategories = {
  bb: [
    { name: "Restaurantes e bares", value: 450, color: "hsl(var(--chart-1))" },
    { name: "Moradia", value: 1200, color: "hsl(var(--chart-2))" },
    { name: "Transporte", value: 350, color: "hsl(var(--chart-3))" },
    { name: "Lazer", value: 180, color: "hsl(var(--chart-4))" },
    { name: "Saúde", value: 220, color: "hsl(var(--chart-5))" },
  ],
  nubank: [
    { name: "Restaurantes e bares", value: 550, color: "hsl(var(--chart-1))" },
    { name: "Moradia", value: 450, color: "hsl(var(--chart-2))" },
    { name: "Transporte", value: 250, color: "hsl(var(--chart-3))" },
    { name: "Lazer", value: 380, color: "hsl(var(--chart-4))" },
    { name: "Saúde", value: 300, color: "hsl(var(--chart-5))" },
  ],
  itau: [
    { name: "Restaurantes e bares", value: 250, color: "hsl(var(--chart-1))" },
    { name: "Moradia", value: 800, color: "hsl(var(--chart-2))" },
    { name: "Transporte", value: 250, color: "hsl(var(--chart-3))" },
    { name: "Lazer", value: 0, color: "hsl(var(--chart-4))" },
    { name: "Saúde", value: 200, color: "hsl(var(--chart-5))" },
  ],
};

export function SpendingCategories() {
  return (
    <Card className="col-span-1 md:col-span-2 lg:col-span-1">
      <CardHeader>
        <CardTitle>Gastos por Categoria</CardTitle>
        <CardDescription>Análise dos seus gastos mensais</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all">
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todos</TabsTrigger>
            <TabsTrigger value="bb">Banco do Brasil</TabsTrigger>
            <TabsTrigger value="nubank">Nubank</TabsTrigger>
            <TabsTrigger value="itau">Itaú</TabsTrigger>
          </TabsList>
          <TabsContent value="all" className="h-[300px]">
            <ChartContainer
              config={spendingCategories.reduce(
                (
                  acc: { [key: string]: { label: string; color: string } },
                  category
                ) => {
                  acc[category.name] = {
                    label: category.name,
                    color: category.color,
                  };
                  return acc;
                },
                {} as { [key: string]: { label: string; color: string } }
              )}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={spendingCategories}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {spendingCategories.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltipContent />} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </ChartContainer>
          </TabsContent>
          <TabsContent value="bb" className="h-[300px]">
            <ChartContainer
              config={bankCategories.bb.reduce(
                (
                  acc: { [key: string]: { label: string; color: string } },
                  category
                ) => {
                  acc[category.name] = {
                    label: category.name,
                    color: category.color,
                  };
                  return acc;
                },
                {} as { [key: string]: { label: string; color: string } }
              )}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={bankCategories.bb}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {bankCategories.bb.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltipContent />} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </ChartContainer>
          </TabsContent>
          <TabsContent value="nubank" className="h-[300px]">
            <ChartContainer
              config={bankCategories.nubank.reduce(
                (
                  acc: { [key: string]: { label: string; color: string } },
                  category
                ) => {
                  acc[category.name] = {
                    label: category.name,
                    color: category.color,
                  };
                  return acc;
                },
                {} as { [key: string]: { label: string; color: string } }
              )}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={bankCategories.nubank}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {bankCategories.nubank.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltipContent />} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </ChartContainer>
          </TabsContent>
          <TabsContent value="itau" className="h-[300px]">
            <ChartContainer
              config={bankCategories.itau.reduce(
                (acc, category) => {
                  acc[category.name] = {
                    label: category.name,
                    color: category.color,
                  };
                  return acc;
                },
                {} as { [key: string]: { label: string; color: string } }
              )}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={bankCategories.itau}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {bankCategories.itau.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltipContent />} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </ChartContainer>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
