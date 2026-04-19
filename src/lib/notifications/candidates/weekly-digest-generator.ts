import type {
  InsightCandidate,
  NotificationSnapshot,
  SnapshotBreakdownItem,
  SnapshotMetric,
} from "../contracts";
import type { CandidateGenerator, CandidateGeneratorParams } from "./types";

const WEEKLY_DIGEST_NOTIFICATION_KIND = "weekly_digest";
const MIN_MEANINGFUL_DELTA_CENTS = 1000;
const MIN_MEANINGFUL_ABSOLUTE_CENTS = 1000;
const NO_WEEKLY_TRANSACTIONS_REASON = "no_weekly_transactions_in_period";
const EXPENSES_DOMINANT_RATIO = 1.05;
const INCOME_DOMINANT_RATIO = 1.2;
const BASE_RELEVANCE_ELIGIBLE = 0.55;
const VOLATILITY_RELEVANCE_WEIGHT = 0.3;
const NET_RATIO_RELEVANCE_WEIGHT = 0.15;
const BASE_PRIORITY_ELIGIBLE = 0.4;
const RELEVANCE_PRIORITY_WEIGHT = 0.35;
const VOLATILITY_PRIORITY_WEIGHT = 0.25;
const INELIGIBLE_RELEVANCE = 0.2;
const ELIGIBLE_CONFIDENCE = 0.9;
const INELIGIBLE_CONFIDENCE = 0.45;
const INELIGIBLE_PRIORITY = 0.15;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function findSectionMetric(
  metrics: SnapshotMetric[],
  key: string
): SnapshotMetric | null {
  return metrics.find(metric => metric.key === key) ?? null;
}

function findLargestExpenseCategory(
  snapshot: NotificationSnapshot
): SnapshotBreakdownItem | null {
  const items =
    snapshot.expenses.breakdowns?.find(
      breakdown => breakdown.key === "largest_expense_category"
    )?.items ?? [];

  return items[0] ?? null;
}

function buildSuppressionReasons(params: {
  snapshot: NotificationSnapshot;
  totalIncome: SnapshotMetric | null;
  totalExpenses: SnapshotMetric | null;
  netCashflow: SnapshotMetric | null;
  largestCategory: SnapshotBreakdownItem | null;
}): string[] {
  const { snapshot, totalIncome, totalExpenses, netCashflow, largestCategory } =
    params;
  const reasons: string[] = [];

  if (snapshot.income.status !== "available") {
    reasons.push("income_section_unavailable");
  }
  if (snapshot.expenses.status !== "available") {
    reasons.push("expenses_section_unavailable");
  }

  if (!totalIncome || !totalExpenses || !netCashflow) {
    reasons.push("missing_summary_metrics");
  }

  const incomeValue = totalIncome?.value ?? 0;
  const expensesValue = totalExpenses?.value ?? 0;
  const netValue = netCashflow?.value ?? 0;
  const incomeDelta = totalIncome?.delta ?? 0;
  const netDelta = netCashflow?.delta ?? 0;
  const expensesDelta = totalExpenses?.delta ?? 0;

  const hasMeaningfulAbsoluteSignal =
    Math.abs(incomeValue) >= MIN_MEANINGFUL_ABSOLUTE_CENTS ||
    Math.abs(expensesValue) >= MIN_MEANINGFUL_ABSOLUTE_CENTS ||
    Math.abs(netValue) >= MIN_MEANINGFUL_ABSOLUTE_CENTS;
  const hasMeaningfulDelta =
    Math.abs(incomeDelta) >= MIN_MEANINGFUL_DELTA_CENTS ||
    Math.abs(netDelta) >= MIN_MEANINGFUL_DELTA_CENTS ||
    Math.abs(expensesDelta) >= MIN_MEANINGFUL_DELTA_CENTS;
  const hasCategorySignal =
    Math.abs(largestCategory?.amount ?? 0) >= MIN_MEANINGFUL_ABSOLUTE_CENTS;
  const hasNoWeeklyTransactions = incomeValue === 0 && expensesValue === 0;

  if (reasons.length === 0 && hasNoWeeklyTransactions) {
    reasons.push(NO_WEEKLY_TRANSACTIONS_REASON);
  }

  if (
    reasons.length === 0 &&
    !hasMeaningfulAbsoluteSignal &&
    !hasMeaningfulDelta &&
    !hasCategorySignal
  ) {
    reasons.push("no_meaningful_weekly_signal");
  }

  return reasons;
}

function selectTheme(params: {
  totalIncome: SnapshotMetric | null;
  totalExpenses: SnapshotMetric | null;
  netCashflow: SnapshotMetric | null;
}): InsightCandidate["theme"] {
  const income = params.totalIncome?.value ?? 0;
  const expenses = params.totalExpenses?.value ?? 0;
  const net = params.netCashflow?.value ?? 0;

  if (expenses > income * EXPENSES_DOMINANT_RATIO) {
    return "expenses";
  }

  if (income > expenses * INCOME_DOMINANT_RATIO) {
    return "income";
  }

  if (net < 0) {
    return "expenses";
  }

  return "cashflow";
}

function buildScores(params: {
  totalIncome: SnapshotMetric | null;
  totalExpenses: SnapshotMetric | null;
  netCashflow: SnapshotMetric | null;
  eligible: boolean;
}): InsightCandidate["score"] {
  const income = Math.abs(params.totalIncome?.value ?? 0);
  const expenses = Math.abs(params.totalExpenses?.value ?? 0);
  const net = Math.abs(params.netCashflow?.value ?? 0);
  const totalFlow = income + expenses;
  const volatilityRatio =
    totalFlow === 0
      ? 0
      : clamp(Math.abs((params.totalExpenses?.delta ?? 0) / totalFlow), 0, 1);
  const netRatio = totalFlow === 0 ? 0 : clamp(net / totalFlow, 0, 1);

  // Keep weights explicit so future generators can evolve the scoring model
  // intentionally instead of inheriting unexplained numeric literals.
  const relevance = params.eligible
    ? clamp(
        BASE_RELEVANCE_ELIGIBLE +
          volatilityRatio * VOLATILITY_RELEVANCE_WEIGHT +
          netRatio * NET_RATIO_RELEVANCE_WEIGHT,
        0,
        1
      )
    : INELIGIBLE_RELEVANCE;
  const confidence =
    params.eligible &&
    params.totalIncome &&
    params.totalExpenses &&
    params.netCashflow
      ? ELIGIBLE_CONFIDENCE
      : INELIGIBLE_CONFIDENCE;
  const priority = params.eligible
    ? clamp(
        BASE_PRIORITY_ELIGIBLE +
          relevance * RELEVANCE_PRIORITY_WEIGHT +
          volatilityRatio * VOLATILITY_PRIORITY_WEIGHT,
        0,
        1
      )
    : INELIGIBLE_PRIORITY;
  const total = Number(((relevance + confidence + priority) / 3).toFixed(3));

  return {
    relevance: Number(relevance.toFixed(3)),
    confidence: Number(confidence.toFixed(3)),
    priority: Number(priority.toFixed(3)),
    total,
  };
}

function buildReasoningSummary(params: {
  theme: InsightCandidate["theme"];
  eligible: boolean;
}): string {
  if (!params.eligible) {
    return "Resumo semanal não gerado porque não há sinais financeiros relevantes no período.";
  }

  if (params.theme === "expenses") {
    return "Resumo semanal com foco em pressão de despesas no período.";
  }

  if (params.theme === "income") {
    return "Resumo semanal com foco em força de receitas no período.";
  }

  return "Resumo semanal com foco no equilíbrio entre receitas e despesas no período.";
}

function buildEvidence(params: {
  totalIncome: SnapshotMetric | null;
  totalExpenses: SnapshotMetric | null;
  netCashflow: SnapshotMetric | null;
  largestCategory: SnapshotBreakdownItem | null;
  eligible: boolean;
}): InsightCandidate["evidence"] {
  if (!params.eligible) {
    return [];
  }

  const evidence: InsightCandidate["evidence"] = [];

  if (params.totalIncome) {
    evidence.push({
      sectionKey: "income",
      metricKey: "total_income",
      statement: `Income total for the week is ${params.totalIncome.value ?? 0} cents.`,
      comparisonBasis: "same_period",
    });
  }

  if (params.totalExpenses) {
    evidence.push({
      sectionKey: "expenses",
      metricKey: "total_expenses",
      statement: `Expense total for the week is ${params.totalExpenses.value ?? 0} cents.`,
      comparisonBasis: "same_period",
    });
  }

  if (params.netCashflow) {
    evidence.push({
      sectionKey: "expenses",
      metricKey: "net_cashflow",
      statement: `Net cashflow for the week is ${params.netCashflow.value ?? 0} cents.`,
      comparisonBasis: "income_minus_expenses",
    });
  }

  if (params.largestCategory) {
    evidence.push({
      sectionKey: "expenses",
      breakdownKey: "largest_expense_category",
      breakdownItemKey: params.largestCategory.key,
      statement: `${params.largestCategory.label} is the largest expense category in the week.`,
      comparisonBasis: "expense_categories_top1",
    });
  }

  return evidence;
}

function buildKeyFacts(params: {
  totalIncome: SnapshotMetric | null;
  totalExpenses: SnapshotMetric | null;
  netCashflow: SnapshotMetric | null;
  largestCategory: SnapshotBreakdownItem | null;
  eligible: boolean;
}): string[] {
  if (!params.eligible) {
    return [];
  }

  const facts = [
    `income_cents=${params.totalIncome?.value ?? 0}`,
    `expenses_cents=${params.totalExpenses?.value ?? 0}`,
    `net_cashflow_cents=${params.netCashflow?.value ?? 0}`,
  ];

  if (params.largestCategory) {
    facts.push(
      `largest_expense_category=${sanitizeKeyFactValue(params.largestCategory.key)}:${params.largestCategory.amount ?? 0}`
    );
  }

  return facts;
}

function sanitizeKeyFactValue(value: string): string {
  return value.replace(/[:=]/g, "_");
}

function buildHeadlineAngle(
  theme: InsightCandidate["theme"],
  eligible: boolean
): string {
  if (!eligible) {
    return "weekly_digest_insufficient_signal";
  }

  if (theme === "expenses") {
    return "weekly_digest_expenses_focus";
  }

  if (theme === "income") {
    return "weekly_digest_income_focus";
  }

  return "weekly_digest_cashflow_focus";
}

export function generateWeeklyDigestCandidate({
  input,
  snapshot,
}: CandidateGeneratorParams): InsightCandidate {
  const totalIncome = findSectionMetric(
    snapshot.income.summaryMetrics,
    "total_income"
  );
  const totalExpenses = findSectionMetric(
    snapshot.expenses.summaryMetrics,
    "total_expenses"
  );
  const netCashflow = findSectionMetric(
    snapshot.expenses.summaryMetrics,
    "net_cashflow"
  );
  const largestCategory = findLargestExpenseCategory(snapshot);

  const suppressionReasons = buildSuppressionReasons({
    snapshot,
    totalIncome,
    totalExpenses,
    netCashflow,
    largestCategory,
  });

  const eligible = suppressionReasons.length === 0;
  const theme = selectTheme({ totalIncome, totalExpenses, netCashflow });
  const score = buildScores({
    totalIncome,
    totalExpenses,
    netCashflow,
    eligible,
  });

  return {
    id: `${WEEKLY_DIGEST_NOTIFICATION_KIND}:${input.userId}:${input.idempotency.periodKey}`,
    notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
    tags: [WEEKLY_DIGEST_NOTIFICATION_KIND, theme, snapshot.period.kind],
    theme,
    period: snapshot.period,
    score,
    priority: Math.round(score.priority * 100),
    confidence: score.confidence,
    reasoningSummary: buildReasoningSummary({
      theme,
      eligible,
    }),
    evidence: buildEvidence({
      totalIncome,
      totalExpenses,
      netCashflow,
      largestCategory,
      eligible,
    }),
    eligible,
    ...(suppressionReasons.length > 0 ? { suppressionReasons } : {}),
    contentBrief: {
      headlineAngle: buildHeadlineAngle(theme, eligible),
      keyFacts: buildKeyFacts({
        totalIncome,
        totalExpenses,
        netCashflow,
        largestCategory,
        eligible,
      }),
      suggestedHighlights: eligible
        ? [
            {
              id: "weekly_digest_primary",
              text: "Resumo semanal preparado com base em receitas, despesas e saldo líquido.",
            },
          ]
        : [],
    },
  };
}

export const weeklyDigestCandidateGenerator: CandidateGenerator = {
  kind: WEEKLY_DIGEST_NOTIFICATION_KIND,
  generate: generateWeeklyDigestCandidate,
};
