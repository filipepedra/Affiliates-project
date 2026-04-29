import type { NotificationSnapshot } from "../contracts";
import type { HistoricalExpenseBaseline } from "./fetch-monthly-expense-baseline";

export const WEEKLY_CASE_THRESHOLDS = {
  TOTAL_HIGH_RATIO: 1.5,
  TOTAL_LOW_RATIO: 0.5,
  CATEGORY_ANOMALY_RATIO: 2.0,
} as const;

export type WeeklyCase = "A" | "B" | "C" | "D" | "E";

export type WeeklyCaseContext = {
  case: WeeklyCase;
  totalExpensesCents: number;
  weeklyBaselineCents: number;
  hasHistoricalBaseline: boolean;
  anomalousCategory?: {
    label: string;
    currentCents: number;
    baselineCents: number;
  };
  totalBelowPatternWhileCategoryAnomalous: boolean;
  top3Categories: Array<{ label: string; amountCents: number }>;
  totalIncomeCents: number;
  periodLabel: string;
};

// ─── helpers ───────────────────────────────────────────────────────────────

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function formatCents(cents: number): string {
  return currencyFormatter.format(cents / 100).replace(/\u00a0/g, " ");
}

function formatDate(isoString: string): string {
  const datePart = isoString.split("T")[0] ?? isoString;
  const [year, month, day] = datePart.split("-");
  if (!year || !month || !day) return datePart;
  return `${day}/${month}/${year}`;
}

// Strip control characters, collapse whitespace, and hard-cap length so
// category labels derived from merchant strings cannot inject prompt instructions.
function sanitizeLabelForPrompt(label: string): string {
  return (
    label
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 64)
  );
}

function findExpenseMetric(snapshot: NotificationSnapshot, key: string) {
  return snapshot.expenses.summaryMetrics.find(m => m.key === key) ?? null;
}

function findBreakdownItems(
  snapshot: NotificationSnapshot,
  breakdownKey: string
) {
  return (
    snapshot.expenses.breakdowns?.find(b => b.key === breakdownKey)?.items ?? []
  );
}

// ─── classifier ────────────────────────────────────────────────────────────

export function classifyWeeklySnapshotCase(
  snapshot: NotificationSnapshot,
  baseline: HistoricalExpenseBaseline | null
): WeeklyCaseContext {
  const totalExpensesMetric = findExpenseMetric(snapshot, "total_expenses");
  const totalExpensesCents = totalExpensesMetric?.value ?? 0;
  const prevWeekTotalCents = totalExpensesMetric?.previousValue ?? 0;

  const incomeMetric = snapshot.income.summaryMetrics.find(
    m => m.key === "total_income"
  );
  const totalIncomeCents = incomeMetric?.value ?? 0;

  const allCurrentCategories = findBreakdownItems(
    snapshot,
    "expense_categories_all"
  );
  const allPreviousCategories = findBreakdownItems(
    snapshot,
    "expense_categories_all_previous_week"
  );

  const periodLabel = `${formatDate(snapshot.period.startAt)} a ${formatDate(snapshot.period.endAt)}`;

  // Derive top-3 directly from allCurrentCategories so there is a single
  // source of truth and no risk of the two breakdowns diverging.
  const top3Categories = [...allCurrentCategories]
    .filter(item => item.amount != null && item.amount > 0)
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
    .slice(0, 3)
    .map(item => ({ label: item.label, amountCents: item.amount! }));

  // Determine the comparison baseline (monthly historical or cold-start fallback)
  let weeklyBaselineCents: number;
  let hasHistoricalBaseline: boolean;
  let categoryBaselineMap: Map<string, number>; // label → baseline cents

  if (baseline !== null && baseline.weeklyAverageCents > 0) {
    weeklyBaselineCents = baseline.weeklyAverageCents;
    hasHistoricalBaseline = true;
    categoryBaselineMap = new Map(
      Object.entries(baseline.byCategory).map(([label, cat]) => [
        label,
        cat.weeklyAverageCents,
      ])
    );
  } else if (prevWeekTotalCents > 0) {
    // Cold-start: use previous week as proxy.
    // Both the snapshot breakdowns and fetchMonthlyExpenseBaseline go through
    // normalizeCategoryForDisplay, so labels match without additional normalization.
    weeklyBaselineCents = prevWeekTotalCents;
    hasHistoricalBaseline = false;
    categoryBaselineMap = new Map(
      allPreviousCategories
        .filter(item => item.amount != null && item.amount > 0)
        .map(item => [item.label, item.amount!])
    );
  } else {
    // No baseline available at all
    weeklyBaselineCents = 0;
    hasHistoricalBaseline = false;
    categoryBaselineMap = new Map();
  }

  const base = {
    totalExpensesCents,
    weeklyBaselineCents,
    hasHistoricalBaseline,
    top3Categories,
    totalIncomeCents,
    periodLabel,
  };

  // Case A: no expense transactions
  if (totalExpensesCents === 0) {
    return {
      case: "A",
      ...base,
      totalBelowPatternWhileCategoryAnomalous: false,
    };
  }

  // Case B: category anomaly — pick the most anomalous one (wins over C and D)
  let anomalousCategory: WeeklyCaseContext["anomalousCategory"];
  let highestRatio = 0;

  for (const item of allCurrentCategories) {
    if (item.amount == null || item.amount <= 0) continue;
    const baselineCents = categoryBaselineMap.get(item.label);
    if (!baselineCents || baselineCents === 0) continue;
    const ratio = item.amount / baselineCents;
    if (
      ratio >= WEEKLY_CASE_THRESHOLDS.CATEGORY_ANOMALY_RATIO &&
      ratio > highestRatio
    ) {
      highestRatio = ratio;
      anomalousCategory = {
        label: item.label,
        currentCents: item.amount,
        baselineCents,
      };
    }
  }

  if (anomalousCategory) {
    const totalBelowPatternWhileCategoryAnomalous =
      weeklyBaselineCents > 0 &&
      totalExpensesCents <=
        WEEKLY_CASE_THRESHOLDS.TOTAL_LOW_RATIO * weeklyBaselineCents;
    return {
      case: "B",
      ...base,
      anomalousCategory,
      totalBelowPatternWhileCategoryAnomalous,
    };
  }

  // No baseline → can't classify by total ratio; fall through to E
  if (weeklyBaselineCents === 0) {
    return {
      case: "E",
      ...base,
      totalBelowPatternWhileCategoryAnomalous: false,
    };
  }

  // Case C: total much above baseline
  if (
    totalExpensesCents >=
    WEEKLY_CASE_THRESHOLDS.TOTAL_HIGH_RATIO * weeklyBaselineCents
  ) {
    return {
      case: "C",
      ...base,
      totalBelowPatternWhileCategoryAnomalous: false,
    };
  }

  // Case D: total much below baseline
  if (
    totalExpensesCents <=
    WEEKLY_CASE_THRESHOLDS.TOTAL_LOW_RATIO * weeklyBaselineCents
  ) {
    return {
      case: "D",
      ...base,
      totalBelowPatternWhileCategoryAnomalous: false,
    };
  }

  // Case E: normal week
  return {
    case: "E",
    ...base,
    totalBelowPatternWhileCategoryAnomalous: false,
  };
}

// ─── prompt builder ─────────────────────────────────────────────────────────

const CASE_META: Record<
  WeeklyCase,
  { description: string; tone: string; exclude: string }
> = {
  A: {
    description: "Semana sem movimentacao",
    tone: "neutro e informativo, sem julgamento",
    exclude: "analise de categorias (nao ha dados), comparativo com historico",
  },
  B: {
    description: "Gasto anomalo em categoria especifica",
    tone: "observacional, nao julgativo, positivo",
    exclude: "julgamento moral, sugestao de corte imediato",
  },
  C: {
    description: "Gasto total muito acima do padrao",
    tone: "direto, cuidadoso, nao alarmista; normalize com empatia",
    exclude: "tom de panico, lista exaustiva de transacoes",
  },
  D: {
    description: "Semana economica — gasto muito abaixo do padrao",
    tone: "positivo, celebratorio sem exagero; elogie e motive",
    exclude: "alertas desnecessarios, comparativo ansioso",
  },
  E: {
    description: "Semana normal dentro do padrao",
    tone: "informativo e encorajador",
    exclude: "analise forcada de padroes inexistentes",
  },
};

export function buildWeeklyAnalysisPrompt(ctx: WeeklyCaseContext): string {
  const meta = CASE_META[ctx.case];
  const lines: string[] = [];

  // Parte 1 — deterministic structured context
  lines.push(`CASO IDENTIFICADO: ${ctx.case} — ${meta.description}`);
  lines.push("");
  lines.push("DADOS DA SEMANA:");
  lines.push(`- Periodo: ${ctx.periodLabel}`);
  lines.push(`- Total gasto: ${formatCents(ctx.totalExpensesCents)}`);

  if (ctx.weeklyBaselineCents > 0) {
    const baselineLabel = ctx.hasHistoricalBaseline
      ? "Media historica semanal (ultimo mes / 4)"
      : "Referencia da semana anterior (sem historico mensal disponivel)";
    lines.push(`- ${baselineLabel}: ${formatCents(ctx.weeklyBaselineCents)}`);
  } else {
    lines.push(
      "- Media historica semanal: indisponivel (primeira semana registrada)"
    );
  }

  if (ctx.case === "B" && ctx.anomalousCategory) {
    const safeLabel = sanitizeLabelForPrompt(ctx.anomalousCategory.label);
    lines.push(
      `- Categoria anomala: ${safeLabel} — ${formatCents(ctx.anomalousCategory.currentCents)} esta semana vs. ${formatCents(ctx.anomalousCategory.baselineCents)} na media`
    );
    if (ctx.totalBelowPatternWhileCategoryAnomalous) {
      lines.push(
        `- Nota: apesar da anomalia de categoria, o gasto total ficou abaixo da media (${formatCents(ctx.totalExpensesCents)} vs. ${formatCents(ctx.weeklyBaselineCents)})`
      );
    }
  }

  if (ctx.top3Categories.length > 0) {
    const top3Str = ctx.top3Categories
      .map(
        c =>
          `${sanitizeLabelForPrompt(c.label)} (${formatCents(c.amountCents)})`
      )
      .join(", ");
    lines.push(`- Top categorias: ${top3Str}`);
  }

  if (ctx.totalIncomeCents > 0) {
    lines.push(
      `- Renda detectada esta semana: ${formatCents(ctx.totalIncomeCents)}`
    );
  }

  lines.push("");
  lines.push(`TOM OBRIGATORIO: ${meta.tone}`);
  lines.push(`NAO INCLUIR: ${meta.exclude}`);
  lines.push("TAMANHO: maximo 150 palavras, 2-3 paragrafos curtos");
  lines.push("IDIOMA: portugues brasileiro informal mas respeitoso");
  lines.push(
    "VALORES: sempre em Reais absolutos (ex: R$ 1.250,00), nunca em porcentagem na mensagem"
  );
  lines.push("EMOJI: maximo 1-2, apenas quando natural");
  lines.push(
    "POSITIVIDADE: sempre — elogie quem economizou; acolha quem gastou mais com empatia, nao julgamento"
  );

  lines.push("");
  lines.push("FORMATO DE SAIDA (JSON):");
  lines.push(`- "title": exatamente "Análise de ${ctx.periodLabel}"`);
  lines.push(
    '- "summary": narrativa completa (maximo 150 palavras, 2-3 paragrafos)'
  );
  lines.push(
    '- "highlights": exatamente 1 item — a frase mais acionavel da analise'
  );

  // Parte 2 — invariant generation instruction
  lines.push("");
  lines.push(
    "Com base nos dados acima e no caso identificado, escreva uma mensagem de analise semanal para o usuario."
  );
  lines.push(
    "A mensagem deve ser empatica, direta e util — como uma conversa com um amigo que entende de financas."
  );
  lines.push(
    "Nao repita os dados mecanicamente: transforme-os em linguagem natural."
  );
  lines.push("Nao invente fatos, valores ou comparacoes nao fornecidos acima.");
  lines.push(
    "Seja sempre positivo: quem economizou merece elogio; quem gastou mais merece acolhimento e orientacao gentil, nunca julgamento."
  );

  return lines.join("\n");
}
