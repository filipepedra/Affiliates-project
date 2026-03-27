import type {
  NotificationPayloadContent,
  NotificationPayloadHighlight,
} from "../contracts";
import type { ComposerFacts } from "./build-composer-facts";

function normalizeContentText(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

function findMetric(
  facts: ComposerFacts,
  sectionKey: string,
  metricKey: string
): string | undefined {
  return facts.snapshot.metrics.find(
    metric => metric.sectionKey === sectionKey && metric.metricKey === metricKey
  )?.formattedValue;
}

function findBreakdownAmount(
  facts: ComposerFacts,
  sectionKey: string,
  breakdownKey: string
): { label: string; amount?: string } | null {
  const match = facts.snapshot.breakdowns.find(
    breakdown =>
      breakdown.sectionKey === sectionKey &&
      breakdown.breakdownKey === breakdownKey
  );

  if (!match) {
    return null;
  }

  return {
    label: match.label,
    amount: match.formattedAmount,
  };
}

function buildTemplateTitle(facts: ComposerFacts): string {
  const templateByHeadlineAngle: Record<string, string> = {
    weekly_digest_cashflow_focus: "Resumo da sua semana",
    weekly_digest_expenses_focus: "Resumo das suas despesas na semana",
    weekly_digest_income_focus: "Resumo das suas receitas na semana",
    weekly_digest_insufficient_signal: "Resumo semanal em preparação",
  };

  const explicit =
    templateByHeadlineAngle[facts.candidate.contentBrief.headlineAngle];
  if (explicit) {
    return explicit;
  }

  const templateByTheme: Record<string, string> = {
    expenses: "Resumo das suas despesas na semana",
    income: "Resumo das suas receitas na semana",
    cashflow: "Resumo da sua semana",
  };

  return (
    templateByTheme[facts.candidate.theme] ?? "Resumo semanal das suas finanças"
  );
}

function buildDefaultSummary(facts: ComposerFacts): string {
  const periodLabel = facts.period.label;

  if (
    facts.candidate.contentBrief.headlineAngle ===
    "weekly_digest_insufficient_signal"
  ) {
    return `Ainda não há sinais suficientes em ${periodLabel} para um resumo mais específico desta semana.`;
  }

  if (facts.candidate.theme === "expenses") {
    return `Em ${periodLabel}, identificamos maior pressão de despesas no período.`;
  }

  if (facts.candidate.theme === "income") {
    return `Em ${periodLabel}, identificamos maior força de receitas no período.`;
  }

  return `Em ${periodLabel}, consolidamos o resumo semanal com base no seu fluxo de caixa.`;
}

function buildTemplateSummary(facts: ComposerFacts): string {
  const periodLabel = facts.period.label;
  const income = findMetric(facts, "income", "total_income");
  const expenses = findMetric(facts, "expenses", "total_expenses");
  const netCashflow = findMetric(facts, "expenses", "net_cashflow");
  const largestExpenseCategory = findBreakdownAmount(
    facts,
    "expenses",
    "largest_expense_category"
  );

  if (
    facts.candidate.contentBrief.headlineAngle ===
    "weekly_digest_insufficient_signal"
  ) {
    return `Ainda não há sinais suficientes em ${periodLabel} para um resumo mais específico desta semana.`;
  }

  if (
    facts.candidate.contentBrief.headlineAngle === "weekly_digest_income_focus"
  ) {
    if (income && netCashflow) {
      return `Em ${periodLabel}, suas receitas somaram ${income} e o saldo da semana ficou em ${netCashflow}.`;
    }

    if (income) {
      return `Em ${periodLabel}, suas receitas somaram ${income}.`;
    }
  }

  if (
    facts.candidate.contentBrief.headlineAngle ===
    "weekly_digest_expenses_focus"
  ) {
    if (expenses && largestExpenseCategory?.amount) {
      return `Em ${periodLabel}, suas despesas somaram ${expenses}, com ${largestExpenseCategory.label} em ${largestExpenseCategory.amount}.`;
    }

    if (expenses && netCashflow) {
      return `Em ${periodLabel}, suas despesas somaram ${expenses} e o saldo da semana ficou em ${netCashflow}.`;
    }
  }

  if (income && expenses && netCashflow) {
    return `Em ${periodLabel}, suas receitas foram ${income}, suas despesas ficaram em ${expenses} e o saldo fechou em ${netCashflow}.`;
  }

  if (income && expenses) {
    return `Em ${periodLabel}, suas receitas foram ${income} e suas despesas ficaram em ${expenses}.`;
  }

  return buildDefaultSummary(facts);
}

function buildDefaultHighlightText(facts: ComposerFacts): string {
  if (
    facts.candidate.contentBrief.headlineAngle ===
    "weekly_digest_insufficient_signal"
  ) {
    return "Ainda sem sinal suficiente para destacar um insight desta semana.";
  }

  if (facts.candidate.theme === "expenses") {
    return "Destaque da semana: atenção ao nível de despesas.";
  }

  if (facts.candidate.theme === "income") {
    return "Destaque da semana: evolução positiva nas receitas.";
  }

  return "Destaque da semana: equilíbrio entre receitas e despesas.";
}

function buildFallbackHighlights(
  facts: ComposerFacts
): NotificationPayloadHighlight[] {
  const highlights: NotificationPayloadHighlight[] = [];

  for (const draft of facts.candidate.contentBrief.suggestedHighlights) {
    if (highlights.length >= 3) {
      break;
    }

    highlights.push({
      ...(draft.id ? { id: draft.id } : {}),
      text: normalizeContentText(draft.text),
    });
  }

  const income = findMetric(facts, "income", "total_income");
  const expenses = findMetric(facts, "expenses", "total_expenses");
  if (highlights.length < 3 && (income || expenses)) {
    const metricParts = [];
    if (income) {
      metricParts.push(`Receitas: ${income}`);
    }
    if (expenses) {
      metricParts.push(`Despesas: ${expenses}`);
    }

    highlights.push({
      id: "weekly_digest_metrics",
      text: normalizeContentText(metricParts.join(" | ")),
    });
  }

  const largestExpenseCategory = findBreakdownAmount(
    facts,
    "expenses",
    "largest_expense_category"
  );
  if (
    highlights.length < 3 &&
    largestExpenseCategory?.amount &&
    largestExpenseCategory.label
  ) {
    highlights.push({
      id: "weekly_digest_category",
      text: normalizeContentText(
        `${largestExpenseCategory.label}: ${largestExpenseCategory.amount}`
      ),
    });
  }

  if (highlights.length === 0) {
    highlights.push({
      id: "weekly_digest_default",
      text: buildDefaultHighlightText(facts),
    });
  }

  return highlights;
}

export function buildFallbackContent(params: {
  facts: ComposerFacts;
}): NotificationPayloadContent {
  const { facts } = params;

  return {
    title: normalizeContentText(buildTemplateTitle(facts)),
    summary: normalizeContentText(buildTemplateSummary(facts)),
    highlights: buildFallbackHighlights(facts),
    ...(facts.candidate.contentBrief.ctaIntent
      ? {
          cta: {
            ...facts.candidate.contentBrief.ctaIntent,
          },
        }
      : {}),
    locale: facts.locale,
  };
}
