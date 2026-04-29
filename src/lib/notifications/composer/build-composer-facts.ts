import type {
  InsightCandidate,
  InsightCtaIntent,
  InsightHighlightDraft,
  NotificationPeriod,
  NotificationRunInput,
  NotificationSnapshot,
  SnapshotBreakdownItem,
  SnapshotMetric,
} from "../contracts";
import type { SnapshotMetricUnit } from "../contracts/shared";
import type { HistoricalExpenseBaseline } from "./fetch-monthly-expense-baseline";
import {
  buildAllowedNumericTokenSet,
  extractNumericTokens,
} from "./numeric-guard";
import {
  classifyWeeklySnapshotCase,
  formatCents,
  type WeeklyCaseContext,
} from "./weekly-analysis-classifier";

type ComposerFactMetric = {
  sectionKey: string;
  metricKey: string;
  label: string;
  unit: SnapshotMetricUnit;
  formattedValue?: string;
  formattedPreviousValue?: string;
  formattedDelta?: string;
  formattedDeltaPercent?: string;
};

type ComposerFactBreakdown = {
  sectionKey: string;
  breakdownKey: string;
  itemKey: string;
  label: string;
  formattedAmount?: string;
  formattedCount?: string;
  formattedShare?: string;
  formattedRank?: string;
};

type WeeklyAnalysisDerivedFacts = {
  totalExpenses?: string;
  totalIncome?: string;
  incomeCents?: number | null;
  largestExpenseCategoryLabel?: string;
  largestExpenseCategoryAmount?: string;
  largestExpenseCategoryCommonness:
    | "common"
    | "higher_than_usual"
    | "lower_than_usual"
    | "no_previous_data";
};

export type ComposerFacts = {
  locale: "pt-BR";
  notificationKind: string;
  period: {
    value: NotificationPeriod;
    label: string;
    startAt: string;
    endAt: string;
  };
  run: {
    runId: string;
    idempotencyKey: string;
    periodKey: string;
    dedupeKey: string;
  };
  candidate: {
    id: string;
    theme: InsightCandidate["theme"];
    priority: number;
    reasoningSummary: string;
    evidence: string[];
    tags: string[];
    contentBrief: {
      headlineAngle: string;
      keyFacts: string[];
      suggestedHighlights: InsightHighlightDraft[];
      ctaIntent?: InsightCtaIntent;
    };
  };
  snapshot: {
    metrics: ComposerFactMetric[];
    breakdowns: ComposerFactBreakdown[];
  };
  weeklyAnalysis: WeeklyAnalysisDerivedFacts;
  weeklyCaseContext?: WeeklyCaseContext;
  promptFacts: string[];
  allowedNumericTokens: Set<string>;
};

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const integerFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

const decimalFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const percentFormatter = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function normalizeFormattedValue(value: string): string {
  return value.replace(/\u00a0/g, " ");
}

function formatIsoDate(isoDateTime: string): string {
  const datePart = isoDateTime.split("T")[0] ?? isoDateTime;
  const [year, month, day] = datePart.split("-");

  if (!year || !month || !day) {
    return datePart;
  }

  return `${day}/${month}/${year}`;
}

function formatPeriodLabel(period: NotificationPeriod): string {
  if (period.label?.trim()) {
    return period.label.trim();
  }

  return `${formatIsoDate(period.startAt)} a ${formatIsoDate(period.endAt)}`;
}

function formatNumericValue(
  value: number | null | undefined,
  unit: SnapshotMetricUnit
): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }

  if (unit === "currency_cents") {
    return normalizeFormattedValue(currencyFormatter.format(value / 100));
  }

  if (unit === "percent") {
    return normalizeFormattedValue(percentFormatter.format(value));
  }

  if (unit === "count") {
    return normalizeFormattedValue(integerFormatter.format(value));
  }

  return normalizeFormattedValue(decimalFormatter.format(value));
}

function buildMetricFact(metric: SnapshotMetric): ComposerFactMetric {
  const formattedValue = formatNumericValue(metric.value, metric.unit);
  const formattedPreviousValue = formatNumericValue(
    metric.previousValue,
    metric.unit
  );
  const formattedDelta = formatNumericValue(metric.delta, metric.unit);
  const formattedDeltaPercent = formatNumericValue(
    metric.deltaPercent,
    "percent"
  );

  return {
    sectionKey: "",
    metricKey: metric.key,
    label: metric.label,
    unit: metric.unit,
    ...(formattedValue ? { formattedValue } : {}),
    ...(formattedPreviousValue ? { formattedPreviousValue } : {}),
    ...(formattedDelta ? { formattedDelta } : {}),
    ...(formattedDeltaPercent ? { formattedDeltaPercent } : {}),
  };
}

function buildBreakdownFact(
  item: SnapshotBreakdownItem
): Omit<ComposerFactBreakdown, "sectionKey" | "breakdownKey"> {
  return {
    itemKey: item.key,
    label: item.label,
    ...(item.amount !== undefined && item.amount !== null
      ? {
          formattedAmount: normalizeFormattedValue(
            currencyFormatter.format(item.amount / 100)
          ),
        }
      : {}),
    ...(item.count !== undefined && item.count !== null
      ? {
          formattedCount: normalizeFormattedValue(
            integerFormatter.format(item.count)
          ),
        }
      : {}),
    ...(item.share !== undefined && item.share !== null
      ? {
          formattedShare: normalizeFormattedValue(
            percentFormatter.format(item.share)
          ),
        }
      : {}),
    ...(item.rank !== undefined && item.rank !== null
      ? {
          formattedRank: normalizeFormattedValue(
            integerFormatter.format(item.rank)
          ),
        }
      : {}),
  };
}

function findMetric(
  snapshot: NotificationSnapshot,
  sectionKey: string,
  metricKey: string
): SnapshotMetric | null {
  const section = snapshot[sectionKey as keyof NotificationSnapshot];

  if (
    !section ||
    typeof section !== "object" ||
    !("summaryMetrics" in section) ||
    !Array.isArray(section.summaryMetrics)
  ) {
    return null;
  }

  return (
    section.summaryMetrics.find(metric => metric.key === metricKey) ?? null
  );
}

function findBreakdownItem(
  snapshot: NotificationSnapshot,
  sectionKey: string,
  breakdownKey: string,
  itemKey: string
): SnapshotBreakdownItem | null {
  const section = snapshot[sectionKey as keyof NotificationSnapshot];

  if (
    !section ||
    typeof section !== "object" ||
    !("breakdowns" in section) ||
    !Array.isArray(section.breakdowns)
  ) {
    return null;
  }

  const breakdown = section.breakdowns.find(
    candidateBreakdown => candidateBreakdown.key === breakdownKey
  );

  return breakdown?.items.find(item => item.key === itemKey) ?? null;
}

function findBreakdown(
  snapshot: NotificationSnapshot,
  sectionKey: string,
  breakdownKey: string
): SnapshotBreakdownItem[] {
  const section = snapshot[sectionKey as keyof NotificationSnapshot];

  if (
    !section ||
    typeof section !== "object" ||
    !("breakdowns" in section) ||
    !Array.isArray(section.breakdowns)
  ) {
    return [];
  }

  const breakdown = section.breakdowns.find(
    candidateBreakdown => candidateBreakdown.key === breakdownKey
  );

  return breakdown?.items ?? [];
}

function sanitizePromptText(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildPromptFacts(params: {
  facts: Omit<ComposerFacts, "promptFacts" | "allowedNumericTokens">;
}): string[] {
  const { facts } = params;
  const promptFacts: string[] = [
    `notificationKind=${sanitizePromptText(facts.notificationKind)}`,
    `period.label=${sanitizePromptText(facts.period.label)}`,
    `period.startAt=${sanitizePromptText(facts.period.startAt)}`,
    `period.endAt=${sanitizePromptText(facts.period.endAt)}`,
    `candidate.id=${sanitizePromptText(facts.candidate.id)}`,
    `candidate.theme=${sanitizePromptText(facts.candidate.theme)}`,
    `candidate.priority=${facts.candidate.priority}`,
    `candidate.reasoningSummary=${sanitizePromptText(
      facts.candidate.reasoningSummary
    )}`,
    `candidate.headlineAngle=${sanitizePromptText(
      facts.candidate.contentBrief.headlineAngle
    )}`,
  ];

  for (const keyFact of facts.candidate.contentBrief.keyFacts) {
    promptFacts.push(`candidate.keyFact=${sanitizePromptText(keyFact)}`);
  }

  for (const statement of facts.candidate.evidence) {
    promptFacts.push(`candidate.evidence=${sanitizePromptText(statement)}`);
  }

  for (const highlight of facts.candidate.contentBrief.suggestedHighlights) {
    promptFacts.push(
      `candidate.suggestedHighlight=${sanitizePromptText(highlight.text)}`
    );
  }

  if (facts.candidate.contentBrief.ctaIntent) {
    promptFacts.push(
      `candidate.cta=${sanitizePromptText(
        facts.candidate.contentBrief.ctaIntent.label
      )} (${sanitizePromptText(facts.candidate.contentBrief.ctaIntent.actionKey)})`
    );
  }

  for (const metric of facts.snapshot.metrics) {
    const parts = [
      `snapshot.metric=${sanitizePromptText(
        metric.sectionKey
      )}.${sanitizePromptText(metric.metricKey)}`,
      `label=${sanitizePromptText(metric.label)}`,
    ];

    if (metric.formattedValue) {
      parts.push(`value=${metric.formattedValue}`);
    }
    if (metric.formattedPreviousValue) {
      parts.push(`previous=${metric.formattedPreviousValue}`);
    }
    if (metric.formattedDelta) {
      parts.push(`delta=${metric.formattedDelta}`);
    }
    if (metric.formattedDeltaPercent) {
      parts.push(`deltaPercent=${metric.formattedDeltaPercent}`);
    }

    promptFacts.push(parts.join(" | "));
  }

  for (const breakdown of facts.snapshot.breakdowns) {
    const parts = [
      `snapshot.breakdown=${sanitizePromptText(
        breakdown.sectionKey
      )}.${sanitizePromptText(breakdown.breakdownKey)}.${sanitizePromptText(
        breakdown.itemKey
      )}`,
      `label=${sanitizePromptText(breakdown.label)}`,
    ];

    if (breakdown.formattedAmount) {
      parts.push(`amount=${breakdown.formattedAmount}`);
    }
    if (breakdown.formattedCount) {
      parts.push(`count=${breakdown.formattedCount}`);
    }
    if (breakdown.formattedShare) {
      parts.push(`share=${breakdown.formattedShare}`);
    }
    if (breakdown.formattedRank) {
      parts.push(`rank=${breakdown.formattedRank}`);
    }

    promptFacts.push(parts.join(" | "));
  }

  if (facts.notificationKind === "weekly_digest") {
    if (facts.weeklyAnalysis.totalExpenses) {
      promptFacts.push(
        `weekly_analysis.total_expenses=${facts.weeklyAnalysis.totalExpenses}`
      );
    }
    if (
      facts.weeklyAnalysis.totalIncome &&
      (facts.weeklyAnalysis.incomeCents ?? 0) > 0
    ) {
      promptFacts.push(
        `weekly_analysis.total_income=${facts.weeklyAnalysis.totalIncome}`
      );
    }
    if (
      facts.weeklyAnalysis.largestExpenseCategoryLabel &&
      facts.weeklyAnalysis.largestExpenseCategoryAmount
    ) {
      promptFacts.push(
        `weekly_analysis.largest_expense_category=${sanitizePromptText(
          facts.weeklyAnalysis.largestExpenseCategoryLabel
        )} | amount=${facts.weeklyAnalysis.largestExpenseCategoryAmount}`
      );
    }
    promptFacts.push(
      `weekly_analysis.largest_expense_category_commonness=${facts.weeklyAnalysis.largestExpenseCategoryCommonness}`
    );
  }

  return promptFacts;
}

function buildWeeklyAnalysisDerivedFacts(
  snapshot: NotificationSnapshot
): WeeklyAnalysisDerivedFacts {
  const totalExpensesMetric = findMetric(
    snapshot,
    "expenses",
    "total_expenses"
  );
  const totalIncomeMetric = findMetric(snapshot, "income", "total_income");
  const [largestCurrent] = findBreakdown(
    snapshot,
    "expenses",
    "largest_expense_category"
  );

  const previousAll = findBreakdown(
    snapshot,
    "expenses",
    "expense_categories_all_previous_week"
  );

  const previousMatch = largestCurrent
    ? previousAll.find(item => item.label === largestCurrent.label)
    : null;

  const currentAmount = largestCurrent?.amount ?? null;
  const previousAmount = previousMatch?.amount ?? null;

  let commonness: WeeklyAnalysisDerivedFacts["largestExpenseCategoryCommonness"] =
    "no_previous_data";
  if (currentAmount != null && previousAmount != null && previousAmount > 0) {
    const ratio = currentAmount / previousAmount;
    if (ratio >= 0.8 && ratio <= 1.2) {
      commonness = "common";
    } else if (ratio > 1.2) {
      commonness = "higher_than_usual";
    } else {
      commonness = "lower_than_usual";
    }
  }

  return {
    totalExpenses:
      totalExpensesMetric?.unit === "currency_cents"
        ? formatNumericValue(totalExpensesMetric.value, "currency_cents")
        : undefined,
    totalIncome:
      totalIncomeMetric?.unit === "currency_cents"
        ? formatNumericValue(totalIncomeMetric.value, "currency_cents")
        : undefined,
    incomeCents: totalIncomeMetric?.value ?? null,
    largestExpenseCategoryLabel: largestCurrent?.label,
    largestExpenseCategoryAmount:
      largestCurrent?.amount !== null && largestCurrent?.amount !== undefined
        ? formatNumericValue(largestCurrent.amount, "currency_cents")
        : undefined,
    largestExpenseCategoryCommonness: commonness,
  };
}
export function buildComposerFacts(params: {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
  candidate: InsightCandidate;
  weeklyCaseBaseline?: HistoricalExpenseBaseline | null;
}): ComposerFacts {
  const { input, snapshot, candidate } = params;
  const metrics: ComposerFactMetric[] = [];
  const breakdowns: ComposerFactBreakdown[] = [];
  const seenMetricKeys = new Set<string>();
  const seenBreakdownKeys = new Set<string>();

  for (const evidence of candidate.evidence) {
    if (evidence.metricKey) {
      const metricLookupKey = `${evidence.sectionKey}:${evidence.metricKey}`;
      if (!seenMetricKeys.has(metricLookupKey)) {
        const metric = findMetric(
          snapshot,
          evidence.sectionKey,
          evidence.metricKey
        );
        if (metric) {
          metrics.push({
            ...buildMetricFact(metric),
            sectionKey: evidence.sectionKey,
          });
          seenMetricKeys.add(metricLookupKey);
        }
      }
    }

    if (evidence.breakdownKey && evidence.breakdownItemKey) {
      const breakdownLookupKey = `${evidence.sectionKey}:${evidence.breakdownKey}:${evidence.breakdownItemKey}`;
      if (!seenBreakdownKeys.has(breakdownLookupKey)) {
        const item = findBreakdownItem(
          snapshot,
          evidence.sectionKey,
          evidence.breakdownKey,
          evidence.breakdownItemKey
        );
        if (item) {
          breakdowns.push({
            ...buildBreakdownFact(item),
            sectionKey: evidence.sectionKey,
            breakdownKey: evidence.breakdownKey,
          });
          seenBreakdownKeys.add(breakdownLookupKey);
        }
      }
    }
  }

  const periodValue: NotificationPeriod = {
    ...input.period,
    label: formatPeriodLabel(input.period),
  };

  const baseFacts: Omit<ComposerFacts, "promptFacts" | "allowedNumericTokens"> =
    {
      locale: "pt-BR",
      notificationKind: candidate.notificationKind,
      period: {
        value: periodValue,
        label: periodValue.label ?? formatPeriodLabel(periodValue),
        startAt: periodValue.startAt,
        endAt: periodValue.endAt,
      },
      run: {
        runId: input.idempotency.runId,
        idempotencyKey: input.idempotency.idempotencyKey,
        periodKey: input.idempotency.periodKey,
        dedupeKey: input.idempotency.idempotencyKey,
      },
      candidate: {
        id: candidate.id,
        theme: candidate.theme,
        priority: candidate.priority,
        reasoningSummary: candidate.reasoningSummary,
        evidence: candidate.evidence.map(evidence => evidence.statement),
        tags: candidate.tags,
        contentBrief: {
          headlineAngle: candidate.contentBrief.headlineAngle,
          keyFacts: [...candidate.contentBrief.keyFacts],
          suggestedHighlights: candidate.contentBrief.suggestedHighlights.map(
            highlight => ({ ...highlight })
          ),
          ...(candidate.contentBrief.ctaIntent
            ? {
                ctaIntent: {
                  ...candidate.contentBrief.ctaIntent,
                },
              }
            : {}),
        },
      },
      snapshot: {
        metrics,
        breakdowns,
      },
      weeklyAnalysis:
        candidate.notificationKind === "weekly_digest"
          ? buildWeeklyAnalysisDerivedFacts(snapshot)
          : {
              largestExpenseCategoryCommonness: "no_previous_data",
            },
      // Only computed when the caller explicitly passes weeklyCaseBaseline
      // (i.e., styleProfile === "weekly_analysis_followup" was requested).
      // This keeps the gating aligned with a single source of truth in the caller
      // and avoids a Prisma fetch for callers using the default style profile.
      weeklyCaseContext:
        params.weeklyCaseBaseline !== undefined
          ? classifyWeeklySnapshotCase(
              snapshot,
              params.weeklyCaseBaseline ?? null
            )
          : undefined,
    };

  const promptFacts = buildPromptFacts({ facts: baseFacts });
  const allowedNumericTokens = buildAllowedNumericTokenSet(promptFacts);

  if (baseFacts.weeklyCaseContext) {
    const ctx = baseFacts.weeklyCaseContext;

    // Allow all R$ amounts that appear in the prompt so the model can echo them.
    // Uses the same formatCents as the prompt builder to guarantee identical tokens.
    const centsAmounts = [
      ctx.totalExpensesCents,
      ctx.weeklyBaselineCents,
      ctx.totalIncomeCents,
      ...(ctx.anomalousCategory
        ? [
            ctx.anomalousCategory.currentCents,
            ctx.anomalousCategory.baselineCents,
          ]
        : []),
      ...ctx.top3Categories.map(c => c.amountCents),
    ];
    for (const cents of centsAmounts) {
      for (const token of extractNumericTokens(formatCents(cents))) {
        allowedNumericTokens.add(token);
      }
    }

    // Allow numeric tokens that appear in category labels (e.g. "Loja 24h",
    // "Cinema 3D") so the model echoing them back is not incorrectly blocked.
    const labels = [
      ...ctx.top3Categories.map(c => c.label),
      ...(ctx.anomalousCategory ? [ctx.anomalousCategory.label] : []),
    ];
    for (const label of labels) {
      for (const token of extractNumericTokens(label)) {
        allowedNumericTokens.add(token);
      }
    }
  }

  return {
    ...baseFacts,
    promptFacts,
    allowedNumericTokens,
  };
}
