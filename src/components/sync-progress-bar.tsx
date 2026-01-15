"use client";

import { useEffect, useState } from "react";

import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { PolarAngleAxis, RadialBar, RadialBarChart } from "recharts";

type SyncStatus = "PENDING" | "RUNNING" | "SUCCESS" | "ERROR" | "CANCELED" | null;

type SyncStep =
  | "consents"
  | "accounts-details"
  | "accounts-balance"
  | "account-transactions"
  | "credit-cards-details"
  | "bills"
  | "credit-cards-limits"
  | "card-transactions"
  | "unified"
  | "categorization-enqueued"
  | null;

const stepLabels: Record<string, string> = {
  consents: "Sincronizando conexões",
  "accounts-details": "Sincronizando contas",
  "accounts-balance": "Atualizando saldos",
  "account-transactions": "Sincronizando transações",
  "credit-cards-details": "Sincronizando cartões",
  bills: "Sincronizando faturas",
  "credit-cards-limits": "Atualizando limites",
  "card-transactions": "Sincronizando transações do cartão",
  unified: "Unificando transações",
  "categorization-enqueued": "Categorizando transações",
};

const ANIMATED_DOT_SEQUENCE = ["", ".", ".."];

export type SyncProgressBarProps = {
  status: SyncStatus;
  progressPct: number;
  step: SyncStep;
  error: string | null;
  message: string | null;
  isVisible: boolean;
};

export function SyncProgressBar({
  status,
  progressPct,
  step,
  error,
  message,
  isVisible,
}: SyncProgressBarProps) {
  if (!isVisible) {
    return null;
  }

  const clampedProgress = Math.min(100, Math.max(0, progressPct || 0));
  const isError = status === "ERROR";
  const isSuccess = status === "SUCCESS";
  const [dotPhase, setDotPhase] = useState(0);
  const shouldAnimateDots = !isError && !isSuccess;

  useEffect(() => {
    if (!shouldAnimateDots) {
      setDotPhase(0);
      return;
    }

    const interval = setInterval(() => {
      setDotPhase((prev) => (prev + 1) % ANIMATED_DOT_SEQUENCE.length);
    }, 600);

    return () => clearInterval(interval);
  }, [shouldAnimateDots]);

  const baseLabel = isError
    ? "Erro na sincronização"
    : isSuccess
      ? "Sincronização concluída"
      : stepLabels[step ?? ""] || "Sincronizando dados";
  const animatedEllipsisRaw = "." + ANIMATED_DOT_SEQUENCE[dotPhase];
  const animatedEllipsis = shouldAnimateDots ? animatedEllipsisRaw : "";
  const detail = isError
    ? message || error || "Não foi possível concluir a sincronização."
    : null;

  const chartConfig =
    ({
      progress: {
        label: "Progresso",
        color: isError ? "hsl(var(--destructive))" : "hsl(var(--primary))",
      },
    }) satisfies ChartConfig;

  const chartData = [
    {
      name: "progress",
      value: clampedProgress,
      fill: "var(--color-progress)",
    },
  ];

  return (
    <div className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur">
      <div className="container flex h-[64px] items-center justify-between gap-4 px-3 md:px-8 sm:justify-center sm:gap-6">
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center text-center sm:flex-none md:items-start md:justify-start md:text-left">
          <span
            className={cn(
              "flex w-full items-center justify-center gap-0 text-sm font-medium text-center sm:gap-0 md:justify-start md:text-left",
              isError ? "text-destructive" : "text-muted-foreground"
            )}
          >
            <span className="whitespace-nowrap">{baseLabel}</span>
            <span
              className={cn(
                "inline-flex w-[3ch] justify-start tabular-nums transition-opacity duration-200",
                shouldAnimateDots ? "opacity-100" : "opacity-0"
              )}
              aria-hidden={!shouldAnimateDots}
            >
              {animatedEllipsis}
            </span>
          </span>
          {detail ? (
            <span className="text-xs text-destructive line-clamp-1">
              {detail}
            </span>
          ) : null}
        </div>
        <div className="relative flex h-12 w-12 items-center justify-center">
          <ChartContainer config={chartConfig} className="h-12 w-12">
            <RadialBarChart
              data={chartData}
              startAngle={90}
              endAngle={-270}
              innerRadius={20}
              outerRadius={26}
            >
              <PolarAngleAxis
                type="number"
                domain={[0, 100]}
                dataKey="value"
                tick={false}
              />
              <RadialBar dataKey="value" background cornerRadius={10} />
            </RadialBarChart>
          </ChartContainer>
          <span className="absolute text-[10px] font-semibold tabular-nums text-foreground">
            {clampedProgress}%
          </span>
        </div>
      </div>
    </div>
  );
}
