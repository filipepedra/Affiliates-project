import type { Meta, StoryObj } from "@storybook/nextjs";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { TitleHeader } from "@/components/title-header";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Receipt,
  TrendingDown,
} from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { formatCurrency } from "@/lib/utils";

const summaryStoryPath =
  "?path=/story/screens-dividir-gastos--monthly-summary-screen";
const currentExpensesStoryPath =
  "?path=/story/screens-dividir-gastos--current-expenses-screen";

type SummaryCtaVariant = "iconGhost" | "iconOutline" | "iconFabMini";

const monthlyTotals = [
  { month: "Out/2025", total: 1874.45 },
  { month: "Nov/2025", total: 2138.9 },
  { month: "Dez/2025", total: 1962.33 },
  { month: "Jan/2026", total: 2480.1 },
  { month: "Fev/2026", total: 2319.85 },
];

const splitItems = [
  {
    id: "split-1",
    title: "Supermercado Pao de Acucar",
    date: "18 de fev, 20:41",
    amount: 248.9,
    participants: [
      { name: "Thomas", value: 124.45 },
      { name: "Ana", value: 124.45 },
    ],
  },
  {
    id: "split-2",
    title: "Farmacia Drogasil",
    date: "16 de fev, 14:12",
    amount: 92.7,
    participants: [
      { name: "Thomas", value: 46.35 },
      { name: "Ana", value: 46.35 },
    ],
  },
];

function StoryAppShell({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex min-h-screen flex-col bg-background">
        <header className="sticky top-0 z-40 border-b bg-background">
          <div className="container flex h-16 items-center justify-between px-3 py-4 md:px-8">
            <div className="flex items-center">
              <Logo />
            </div>
            <Avatar className="h-8 w-8">
              <AvatarFallback>TM</AvatarFallback>
            </Avatar>
          </div>
        </header>

        <main className="container flex flex-1 flex-col px-6 pb-32 pt-14 md:px-12 md:py-20">
          <div className="mx-auto flex w-full flex-1 flex-col md:w-1/2">
            {children}
          </div>
        </main>
      </div>
    </QueryClientProvider>
  );
}

function SummaryIconCta({ variant }: { variant: SummaryCtaVariant }) {
  if (variant === "iconFabMini") {
    return (
      <div className="fixed bottom-28 right-6 z-30 md:right-10">
        <Button
          asChild
          size="icon"
          className="h-9 w-9 rounded-full shadow-md"
          title="Ver resumo mensal"
          aria-label="Ver resumo mensal"
        >
          <a href={summaryStoryPath}>
            <BarChart3 className="h-4 w-4" />
          </a>
        </Button>
      </div>
    );
  }

  if (variant === "iconOutline") {
    return (
      <div className="flex justify-end">
        <Button
          asChild
          variant="outline"
          size="icon"
          className="h-8 w-8 rounded-full text-muted-foreground"
          title="Ver resumo mensal"
          aria-label="Ver resumo mensal"
        >
          <a href={summaryStoryPath}>
            <BarChart3 className="h-4 w-4" />
          </a>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex justify-end">
      <Button
        asChild
        variant="ghost"
        size="icon"
        className="h-8 w-8 rounded-full text-muted-foreground"
        title="Ver resumo mensal"
        aria-label="Ver resumo mensal"
      >
        <a href={summaryStoryPath}>
          <BarChart3 className="h-4 w-4" />
        </a>
      </Button>
    </div>
  );
}

function CurrentExpensesScreenView({
  summaryCtaVariant = "iconGhost",
}: {
  summaryCtaVariant?: SummaryCtaVariant;
}) {
  return (
    <StoryAppShell>
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6">
        <TitleHeader
          titleText="Gastos do casal"
          backButtonFunction={() => {}}
        />
        <Badge variant="secondary" className="mt-2 text-muted-foreground">
          2 membros
        </Badge>
      </div>

      <div className="space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <TrendingDown className="h-4 w-4" />
            <span>Voce esta devendo</span>
          </div>
          <div className="flex items-center justify-between rounded-xl border bg-white px-3 py-2">
            <div className="flex items-center gap-3">
              <Avatar className="h-9 w-9">
                <AvatarFallback>AN</AvatarFallback>
              </Avatar>
              <p className="text-sm font-medium">Ana Carvalho</p>
            </div>
            <p className="text-sm font-semibold">{formatCurrency(196.3)}</p>
          </div>
        </div>

        <SummaryIconCta variant={summaryCtaVariant} />

        <div className="flex justify-center pt-2">
          <Button type="button" variant="ghost" className="text-primary">
            + Adicionar gastos
          </Button>
        </div>

        <div className="grid gap-4">
          {splitItems.map(split => (
            <Card key={split.id}>
              <CardContent className="space-y-4 py-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-base font-semibold">{split.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {split.date}
                    </p>
                  </div>
                  <p className="text-base font-semibold">
                    {formatCurrency(split.amount)}
                  </p>
                </div>
                <div className="rounded-lg border">
                  {split.participants.map((participant, index) => (
                    <div
                      key={participant.name}
                      className={`flex items-center justify-between px-3 py-2 text-sm ${
                        index > 0 ? "border-t" : ""
                      }`}
                    >
                      <p className="font-medium">{participant.name}</p>
                      <p className="text-muted-foreground">
                        {formatCurrency(participant.value)}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </StoryAppShell>
  );
}

function MonthlySummaryScreenView() {
  const hasMonthlyData = monthlyTotals.length > 0;
  const peakTotal = hasMonthlyData
    ? Math.max(...monthlyTotals.map(item => item.total))
    : 0;
  const currentMonth = hasMonthlyData
    ? monthlyTotals[monthlyTotals.length - 1]
    : null;
  const previousMonth =
    monthlyTotals.length > 1 ? monthlyTotals[monthlyTotals.length - 2] : null;
  const variationPct =
    currentMonth && previousMonth && previousMonth.total !== 0
      ? ((currentMonth.total - previousMonth.total) / previousMonth.total) * 100
      : 0;
  const averageTotal = hasMonthlyData
    ? monthlyTotals.reduce((sum, item) => sum + item.total, 0) /
      monthlyTotals.length
    : 0;
  const currentMonthLabel = currentMonth?.month ?? "Sem dados";
  const previousMonthLabel = previousMonth?.month ?? "mes anterior";

  return (
    <StoryAppShell>
      <div className="flex items-center justify-between gap-4 pb-6">
        <TitleHeader titleText="Resumo mensal" backButtonFunction={() => {}} />
        <Button asChild variant="ghost" size="sm">
          <a href={currentExpensesStoryPath}>Voltar</a>
        </Button>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardDescription className="flex items-center gap-2 text-xs">
              <CalendarDays className="h-4 w-4" />
              Ultimos 5 meses
            </CardDescription>
            <CardTitle className="text-3xl">
              {formatCurrency(currentMonth?.total ?? 0)}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {currentMonthLabel} •{" "}
              <span
                className={
                  variationPct <= 0
                    ? "font-semibold text-emerald-600"
                    : "font-semibold text-rose-600"
                }
              >
                {variationPct.toFixed(1).replace(".", ",")}%
              </span>{" "}
              {previousMonth ? `vs ${previousMonthLabel}` : "sem comparacao"}
            </p>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Total gasto por mes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {monthlyTotals.map(item => {
              const widthPct =
                peakTotal > 0 ? (item.total / peakTotal) * 100 : 0;
              return (
                <div key={item.month} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{item.month}</span>
                    <span className="text-muted-foreground">
                      {formatCurrency(item.total)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-muted">
                    <div
                      className="h-2 rounded-full bg-primary transition-all"
                      style={{ width: `${Math.max(widthPct, 12)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardContent className="py-5">
              <p className="text-xs uppercase text-muted-foreground">
                Media 5 meses
              </p>
              <p className="mt-1 text-xl font-semibold">
                {formatCurrency(averageTotal)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-5">
              <p className="text-xs uppercase text-muted-foreground">
                Maior pico
              </p>
              <p className="mt-1 text-xl font-semibold">
                {formatCurrency(peakTotal)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Jan/2026</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium">
                  Ver detalhes por categoria
                </p>
                <p className="text-xs text-muted-foreground">
                  Mercado, moradia, transporte e mais
                </p>
              </div>
            </div>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
          </CardContent>
        </Card>
      </div>
    </StoryAppShell>
  );
}

const meta = {
  title: "Screens/Dividir gastos",
  parameters: {
    layout: "fullscreen",
  },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const CurrentExpensesScreen: Story = {
  render: () => <CurrentExpensesScreenView summaryCtaVariant="iconGhost" />,
};

export const MonthlySummaryScreen: Story = {
  render: () => <MonthlySummaryScreenView />,
};
