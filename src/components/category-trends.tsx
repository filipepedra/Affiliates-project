"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Mock data - would come from API in real application
const monthlyData = [
  {
    month: "Jan",
    Mercado: 980,
    Moradia: 2450,
    Transporte: 750,
    "Restaurantes e bares": 480,
    Saúde: 650,
  },
  {
    month: "Fev",
    Mercado: 1050,
    Moradia: 2450,
    Transporte: 800,
    "Restaurantes e bares": 520,
    Saúde: 700,
  },
  {
    month: "Mar",
    Mercado: 1100,
    Moradia: 2450,
    Transporte: 780,
    "Restaurantes e bares": 540,
    Saúde: 680,
  },
  {
    month: "Abr",
    Mercado: 1200,
    Moradia: 2450,
    Transporte: 820,
    "Restaurantes e bares": 550,
    Saúde: 710,
  },
  {
    month: "Mai",
    Mercado: 1150,
    Moradia: 2450,
    Transporte: 840,
    "Restaurantes e bares": 530,
    Saúde: 690,
  },
  {
    month: "Jun",
    Mercado: 1180,
    Moradia: 2450,
    Transporte: 830,
    "Restaurantes e bares": 570,
    Saúde: 700,
  },
  {
    month: "Jul",
    Mercado: 1250,
    Moradia: 2450,
    Transporte: 850,
    "Restaurantes e bares": 560,
    Saúde: 720,
  },
];

export function CategoryTrends() {
  const [selectedPeriod, setSelectedPeriod] = useState("year");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    "Mercado",
    "Restaurantes e bares",
    "Transporte",
  ]);

  const categories = Object.keys(monthlyData[0]).filter(key => key !== "month");

  const handleCategoryToggle = (category: string) => {
    if (selectedCategories.includes(category)) {
      setSelectedCategories(selectedCategories.filter(c => c !== category));
    } else {
      setSelectedCategories([...selectedCategories, category]);
    }
  };

  const getCategoryColor = (category: string) => {
    const categoryIndex = categories.indexOf(category);
    const colors = [
      "hsl(var(--chart-1))",
      "hsl(var(--chart-2))",
      "hsl(var(--chart-3))",
      "hsl(var(--chart-4))",
      "hsl(var(--chart-5))",
    ];
    return colors[categoryIndex % colors.length];
  };

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Tendências</CardTitle>
          <CardDescription>
            Evolução dos gastos por categoria ao longo do tempo
          </CardDescription>
        </div>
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
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          {categories.map(category => (
            <button
              key={category}
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                selectedCategories.includes(category)
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground"
              }`}
              onClick={() => handleCategoryToggle(category)}
            >
              {category}
            </button>
          ))}
        </div>

        <div className="h-[300px]">
          <ChartContainer
            config={categories.reduce(
              (
                acc: { [key: string]: { label: string; color: string } },
                category
              ) => {
                acc[category] = {
                  label: category,
                  color: getCategoryColor(category),
                };
                return acc;
              },
              {}
            )}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={monthlyData}
                margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip content={<ChartTooltipContent />} />
                <Legend />
                {selectedCategories.map(category => (
                  <Line
                    key={category}
                    type="monotone"
                    dataKey={category}
                    stroke={getCategoryColor(category)}
                    activeDot={{ r: 8 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </ChartContainer>
        </div>
      </CardContent>
    </Card>
  );
}
