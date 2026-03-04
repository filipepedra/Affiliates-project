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
import { buildAllowedNumericTokenSet } from "./numeric-guard";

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
  return {
    sectionKey: "",
    metricKey: metric.key,
    label: metric.label,
    unit: metric.unit,
    ...(formatNumericValue(metric.value, metric.unit)
      ? { formattedValue: formatNumericValue(metric.value, metric.unit) }
      : {}),
    ...(formatNumericValue(metric.previousValue, metric.unit)
      ? {
          formattedPreviousValue: formatNumericValue(
            metric.previousValue,
            metric.unit
          ),
        }
      : {}),
    ...(formatNumericValue(metric.delta, metric.unit)
      ? { formattedDelta: formatNumericValue(metric.delta, metric.unit) }
      : {}),
    ...(formatNumericValue(metric.deltaPercent, "percent")
      ? {
          formattedDeltaPercent: formatNumericValue(
            metric.deltaPercent,
            "percent"
          ),
        }
      : {}),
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

function buildPromptFacts(params: {
  facts: Omit<ComposerFacts, "promptFacts" | "allowedNumericTokens">;
}): string[] {
  const { facts } = params;
  const promptFacts: string[] = [
    `notificationKind=${facts.notificationKind}`,
    `period.label=${facts.period.label}`,
    `period.startAt=${facts.period.startAt}`,
    `period.endAt=${facts.period.endAt}`,
    `candidate.id=${facts.candidate.id}`,
    `candidate.theme=${facts.candidate.theme}`,
    `candidate.priority=${facts.candidate.priority}`,
    `candidate.reasoningSummary=${facts.candidate.reasoningSummary}`,
    `candidate.headlineAngle=${facts.candidate.contentBrief.headlineAngle}`,
  ];

  for (const keyFact of facts.candidate.contentBrief.keyFacts) {
    promptFacts.push(`candidate.keyFact=${keyFact}`);
  }

  for (const statement of facts.candidate.evidence) {
    promptFacts.push(`candidate.evidence=${statement}`);
  }

  for (const highlight of facts.candidate.contentBrief.suggestedHighlights) {
    promptFacts.push(`candidate.suggestedHighlight=${highlight.text}`);
  }

  if (facts.candidate.contentBrief.ctaIntent) {
    promptFacts.push(
      `candidate.cta=${facts.candidate.contentBrief.ctaIntent.label} (${facts.candidate.contentBrief.ctaIntent.actionKey})`
    );
  }

  for (const metric of facts.snapshot.metrics) {
    const parts = [
      `snapshot.metric=${metric.sectionKey}.${metric.metricKey}`,
      `label=${metric.label}`,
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
      `snapshot.breakdown=${breakdown.sectionKey}.${breakdown.breakdownKey}.${breakdown.itemKey}`,
      `label=${breakdown.label}`,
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

  return promptFacts;
}

function buildDedupeKey(params: {
  input: NotificationRunInput;
  notificationKind: string;
}): string {
  const { input, notificationKind } = params;

  return `${notificationKind}:whatsapp:${input.userId}:${input.idempotency.periodKey}`;
}

export function buildComposerFacts(params: {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
  candidate: InsightCandidate;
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
        dedupeKey: buildDedupeKey({
          input,
          notificationKind: candidate.notificationKind,
        }),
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
    };

  const promptFacts = buildPromptFacts({ facts: baseFacts });

  return {
    ...baseFacts,
    promptFacts,
    allowedNumericTokens: buildAllowedNumericTokenSet(promptFacts),
  };
}
