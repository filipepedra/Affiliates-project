import type {
  NotificationPayloadContent,
  NotificationPayloadHighlight,
} from "../contracts";
import type { ComposerFacts } from "./build-composer-facts";
import type { NotificationComposerStyleProfile } from "./compose-single-notification-payload";

function normalizeContentText(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

function formatIsoDate(isoDateTime: string): string {
  const datePart = isoDateTime.split("T")[0] ?? isoDateTime;
  const [year, month, day] = datePart.split("-");

  if (!year || !month || !day) {
    return datePart;
  }

  return `${day}/${month}/${year}`;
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
    weekly_digest_insufficient_signal: "Sem movimentações nesta semana",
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
    return `Não houve movimentações nas suas contas em ${periodLabel}.`;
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
    return `Não houve movimentações nas suas contas em ${periodLabel}.`;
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
    return "Não houve movimentações nas suas contas neste período.";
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
  styleProfile?: NotificationComposerStyleProfile;
}): NotificationPayloadContent {
  const { facts, styleProfile = "default" } = params;

  if (styleProfile === "weekly_analysis_followup") {
    const title = `Análise de ${formatIsoDate(facts.period.startAt)} a ${formatIsoDate(
      facts.period.endAt
    )}`;
    const totalExpenses = facts.weeklyAnalysis.totalExpenses;
    const totalIncome = facts.weeklyAnalysis.totalIncome;
    const incomeCents = facts.weeklyAnalysis.incomeCents ?? 0;
    const categoryLabel = facts.weeklyAnalysis.largestExpenseCategoryLabel;
    const categoryAmount = facts.weeklyAnalysis.largestExpenseCategoryAmount;

    const summaryParts = [];
    if (totalExpenses) {
      summaryParts.push(`Nesta semana, você gastou ${totalExpenses}.`);
    } else {
      summaryParts.push("Nesta semana, consolidamos seus gastos do período.");
    }
    if (incomeCents > 0 && totalIncome) {
      summaryParts.push(`Entrou ${totalIncome} de receita.`);
    }

    const commonnessTextByCode: Record<
      ComposerFacts["weeklyAnalysis"]["largestExpenseCategoryCommonness"],
      string
    > = {
      common: "Esse padrão parece comum para você em semanas recentes.",
      higher_than_usual: "Esse valor ficou acima do seu padrão semanal recente.",
      lower_than_usual: "Esse valor ficou abaixo do seu padrão semanal recente.",
      no_previous_data:
        "Ainda não há base suficiente para comparar esse padrão semanal.",
    };

    const highlights: NotificationPayloadHighlight[] = [];
    if (categoryLabel && categoryAmount) {
      highlights.push({
        id: "weekly_analysis_top_category",
        text: `${categoryLabel}: ${categoryAmount}.`,
      });
    }
    highlights.push({
      id: "weekly_analysis_category_commonness",
      text: commonnessTextByCode[facts.weeklyAnalysis.largestExpenseCategoryCommonness],
    });

    const motivationalByCode: Record<
      ComposerFacts["weeklyAnalysis"]["largestExpenseCategoryCommonness"],
      string
    > = {
      common:
        "Seu ritmo está consistente. Pequenos ajustes já fazem diferença ao longo do tempo. 🙌",
      higher_than_usual:
        "Tudo bem ter uma semana mais pesada; o importante é ajustar aos poucos para não virar hábito. 💛",
      lower_than_usual:
        "Mandou bem em reduzir gastos nessa semana. Vale comemorar esse avanço! 🎉",
      no_previous_data:
        "Você está construindo seu histórico financeiro; siga em frente, um passo por semana. 🚀",
    };
    highlights.push({
      id: "weekly_analysis_motivational",
      text: motivationalByCode[facts.weeklyAnalysis.largestExpenseCategoryCommonness],
    });

    while (highlights.length > 3) {
      highlights.pop();
    }

    return {
      title: normalizeContentText(title),
      summary: normalizeContentText(summaryParts.join(" ")),
      highlights,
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
