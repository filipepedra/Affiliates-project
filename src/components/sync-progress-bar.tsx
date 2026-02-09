"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import type { SyncStep } from "@/types/sync";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { PolarAngleAxis, RadialBar, RadialBarChart } from "recharts";

type SyncStatus =
  | "QUEUED"
  | "PENDING"
  | "RUNNING"
  | "SUCCESS"
  | "ERROR"
  | "CANCELED"
  | null;

const stepLabels: Record<string, string> = {
  consents: "Sincronizando conexões",
  "accounts-details": "Sincronizando contas",
  "accounts-balance": "Sincronizando contas",
  "account-transactions": "Sincronizando contas",
  "credit-cards-details": "Sincronizando cartões",
  bills: "Sincronizando cartões",
  "credit-cards-limits": "Sincronizando cartões",
  "card-transactions": "Sincronizando cartões",
  unified: "Categorizando transações",
  "categorization-enqueued": "Categorizando transações",
};

const ANIMATED_DOT_SEQUENCE = ["", ".", "..", "..."];
const FALLBACK_LABEL = "Sincronizando dados";
const QUEUED_LABEL = "Sincronização na fila";
const ERROR_LABEL = "Erro na sincronização";
const SUCCESS_LABEL = "Concluído";
const CATEGORIZING_LABEL = "Categorizando transações";
const ANALYZING_LABEL = "Analisando transações";
const MIN_PROGRESS_ANIMATION_MS = 900;
const MAX_PROGRESS_ANIMATION_MS = 1400;
const PROGRESS_MS_PER_PERCENT = 35;

export type SyncProgressBarProps = {
  status: SyncStatus;
  progressPct: number;
  step: SyncStep | null;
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
  const clampedProgress = Math.min(100, Math.max(0, progressPct || 0));
  const isError = status === "ERROR";
  const isSuccess = status === "SUCCESS";
  const [dotPhase, setDotPhase] = useState(0);
  const [displayProgressPct, setDisplayProgressPct] = useState(clampedProgress);
  const shouldAnimateDots = !isError && !isSuccess;
  const shouldReduceMotion = useReducedMotion();
  const progressAnimationFrameRef = useRef<number | null>(null);
  const displayProgressRef = useRef(clampedProgress);

  useEffect(() => {
    displayProgressRef.current = displayProgressPct;
  }, [displayProgressPct]);

  useEffect(() => {
    if (!shouldAnimateDots) {
      setDotPhase(0);
      return;
    }

    const interval = setInterval(() => {
      setDotPhase(prev => (prev + 1) % ANIMATED_DOT_SEQUENCE.length);
    }, 600);

    return () => clearInterval(interval);
  }, [shouldAnimateDots]);

  useEffect(() => {
    if (progressAnimationFrameRef.current !== null) {
      cancelAnimationFrame(progressAnimationFrameRef.current);
      progressAnimationFrameRef.current = null;
    }

    if (shouldReduceMotion) {
      displayProgressRef.current = clampedProgress;
      setDisplayProgressPct(clampedProgress);
      return;
    }

    const startValue = displayProgressRef.current;
    const delta = clampedProgress - startValue;
    if (Math.abs(delta) < 0.1) {
      displayProgressRef.current = clampedProgress;
      setDisplayProgressPct(clampedProgress);
      return;
    }

    const duration = Math.min(
      MAX_PROGRESS_ANIMATION_MS,
      Math.max(
        MIN_PROGRESS_ANIMATION_MS,
        Math.round(Math.abs(delta) * PROGRESS_MS_PER_PERCENT)
      )
    );
    const startTime = performance.now();

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextValue = startValue + delta * eased;
      displayProgressRef.current = nextValue;
      setDisplayProgressPct(nextValue);

      if (progress < 1) {
        progressAnimationFrameRef.current = requestAnimationFrame(animate);
      } else {
        displayProgressRef.current = clampedProgress;
        setDisplayProgressPct(clampedProgress);
        progressAnimationFrameRef.current = null;
      }
    };

    progressAnimationFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (progressAnimationFrameRef.current !== null) {
        cancelAnimationFrame(progressAnimationFrameRef.current);
        progressAnimationFrameRef.current = null;
      }
    };
  }, [clampedProgress, shouldReduceMotion]);

  const projectedMessageLabel = useMemo(() => {
    const normalizedMessage = message?.trim();
    if (!normalizedMessage) return null;
    if (normalizedMessage.startsWith(CATEGORIZING_LABEL)) {
      return CATEGORIZING_LABEL;
    }
    if (normalizedMessage.startsWith(ANALYZING_LABEL)) {
      return ANALYZING_LABEL;
    }
    return null;
  }, [message]);

  const baseLabel = isError
    ? ERROR_LABEL
    : isSuccess
      ? SUCCESS_LABEL
      : status === "QUEUED"
        ? QUEUED_LABEL
        : projectedMessageLabel || stepLabels[step ?? ""] || FALLBACK_LABEL;
  const animatedEllipsisRaw = ANIMATED_DOT_SEQUENCE[dotPhase];
  const animatedEllipsis = shouldAnimateDots ? animatedEllipsisRaw : "";
  const fullLabel = `${baseLabel}${animatedEllipsis}`;
  const detail = isError
    ? message || error || "Não foi possível concluir a sincronização."
    : null;

  const chartConfig = {
    progress: {
      label: "Progresso",
      color: isError ? "hsl(var(--destructive))" : "hsl(var(--primary))",
    },
  } satisfies ChartConfig;

  const chartData = [
    {
      name: "progress",
      value: displayProgressPct,
      fill: "var(--color-progress)",
    },
  ];

  const labelWidth = useMemo(() => {
    const labelCandidates = [
      ERROR_LABEL,
      SUCCESS_LABEL,
      FALLBACK_LABEL,
      QUEUED_LABEL,
      ...Object.values(stepLabels),
    ];

    return Math.max(...labelCandidates.map(label => label.length));
  }, []);

  return (
    <AnimatePresence initial={false}>
      {isVisible ? (
        <motion.div
          className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur"
          initial={shouldReduceMotion ? false : { opacity: 0, y: -8 }}
          animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
        >
          <div className="container flex h-[64px] items-center justify-between gap-4 px-3 md:px-8 sm:justify-center sm:gap-6">
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center text-center sm:flex-none md:items-start md:justify-start md:text-left">
              <span
                className={cn(
                  "flex w-full items-center justify-center text-sm font-medium text-center md:justify-start md:text-left",
                  isError ? "text-destructive" : "text-muted-foreground"
                )}
              >
                <span
                  className="relative inline-block whitespace-nowrap"
                  style={{ width: `${labelWidth + 3}ch` }}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={baseLabel}
                      className="inline-flex items-center tabular-nums text-center md:text-left"
                      initial={shouldReduceMotion ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={
                        shouldReduceMotion ? { opacity: 0 } : { opacity: 0 }
                      }
                      transition={{ duration: 0.2 }}
                    >
                      <span className="sr-only">{fullLabel}</span>
                      <span aria-hidden className="inline-flex items-center">
                        <span>{baseLabel}</span>
                        <span
                          className="ml-[4px] inline-block align-baseline tabular-nums text-left"
                          style={{ minWidth: "3ch" }}
                        >
                          {animatedEllipsis}
                        </span>
                      </span>
                    </motion.span>
                  </AnimatePresence>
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
                  <RadialBar
                    dataKey="value"
                    background
                    cornerRadius={10}
                    isAnimationActive={false}
                  />
                </RadialBarChart>
              </ChartContainer>
              <span className="absolute text-[10px] font-semibold tabular-nums text-foreground">
                {Math.round(displayProgressPct)}%
              </span>
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
