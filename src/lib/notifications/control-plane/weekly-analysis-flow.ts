import {
  createNotificationPayloadRenderer,
  generateInsightCandidates,
  type ComposerFallbackReason,
  type InsightCandidate,
  type NotificationComposerDeps,
  type NotificationPayload,
  type NotificationRunInput,
  type NotificationSnapshot,
} from "@/lib/notifications";
import type { WeeklySnapshotPeriod } from "@/lib/notifications/weekly-snapshot";

const QUICK_REPLY_PREFIX = "open_weekly_analysis" as const;
const QUICK_REPLY_LABEL = "Ver análise" as const;
const WEEKLY_ANALYSIS_MAX_HIGHLIGHTS = 3;
const WEEKLY_ANALYSIS_MAX_TEXT_CHARS = 450;
const CANONICAL_PERIOD_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function buildSilentLogger(): {
  info: () => void;
  warn: () => void;
  error: () => void;
} {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

export function buildWeeklyAnalysisQuickReplyActionKey(
  periodKey: string
): string {
  if (!CANONICAL_PERIOD_KEY_REGEX.test(periodKey)) {
    throw new Error(`periodKey must be YYYY-MM-DD, got "${periodKey}"`);
  }
  return `${QUICK_REPLY_PREFIX}:${periodKey}`;
}

export function parseWeeklyAnalysisQuickReplyActionKey(actionKey: string): {
  periodKey: string;
} | null {
  const match = actionKey.match(
    new RegExp(`^${QUICK_REPLY_PREFIX}:(\\d{4}-\\d{2}-\\d{2})$`)
  );
  if (!match?.[1]) {
    return null;
  }

  return {
    periodKey: match[1],
  };
}

const COMPOSER_FALLBACK_REASON_SET: ReadonlySet<ComposerFallbackReason> =
  new Set([
    "facts_construction",
    "prompt_construction",
    "provider_error",
    "timeout",
    "empty_response",
    "invalid_json",
    "schema_invalid",
    "numeric_guard",
    "invalid_cta_action",
    "unsafe_channel_instruction",
    "final_payload_assembly",
  ]);

function readFallbackReasonFromContext(
  context: Record<string, unknown>
): ComposerFallbackReason | null {
  const extra = context.extra;
  if (!extra || typeof extra !== "object") {
    return null;
  }

  const fallbackReason = (extra as Record<string, unknown>).fallbackReason;
  if (
    typeof fallbackReason === "string" &&
    COMPOSER_FALLBACK_REASON_SET.has(fallbackReason as ComposerFallbackReason)
  ) {
    return fallbackReason as ComposerFallbackReason;
  }

  return null;
}

export function mapWeeklyAnalysisFallbackFailureClass(
  fallbackReason: ComposerFallbackReason
): string {
  switch (fallbackReason) {
    case "timeout":
      return "timeout";
    case "provider_error":
      return "provider_error";
    case "schema_invalid":
      return "schema_invalid";
    case "invalid_json":
      return "invalid_json";
    case "numeric_guard":
      return "numeric_guard_failed";
    default:
      return "unknown";
  }
}

export async function countWeeklyTransactions(params: {
  prisma: {
    unifiedTransactions: {
      count: (args: {
        where: {
          userId: string;
          transactionDate: {
            gte: Date;
            lte: Date;
          };
        };
      }) => Promise<number>;
    };
  };
  userId: string;
  period: WeeklySnapshotPeriod;
}): Promise<number> {
  return params.prisma.unifiedTransactions.count({
    where: {
      userId: params.userId,
      transactionDate: {
        gte: new Date(params.period.startAt),
        lte: new Date(params.period.endAt),
      },
    },
  });
}

export function buildManualWeeklyAnalysisCandidate(
  candidate: InsightCandidate,
  params: {
    hasMovement: boolean;
    actionKey: string;
  }
): InsightCandidate {
  const noMovementHighlight = {
    id: "weekly_analysis_no_activity",
    text: "Não houve movimentações nas suas contas neste período.",
  };

  return {
    ...candidate,
    eligible: true,
    suppressionReasons: undefined,
    contentBrief: {
      ...candidate.contentBrief,
      headlineAngle: params.hasMovement
        ? candidate.contentBrief.headlineAngle
        : "weekly_digest_insufficient_signal",
      keyFacts: params.hasMovement
        ? candidate.contentBrief.keyFacts
        : ["no_weekly_transactions_in_period"],
      suggestedHighlights: params.hasMovement
        ? candidate.contentBrief.suggestedHighlights
        : [noMovementHighlight],
      ctaIntent: {
        label: QUICK_REPLY_LABEL,
        actionKey: params.actionKey,
      },
    },
  };
}

export function buildManualInsightGenerator(params: {
  hasMovement: boolean;
  actionKey: string;
}) {
  return {
    async generateCandidates(input: {
      input: NotificationRunInput;
      snapshot: NotificationSnapshot;
    }) {
      const candidates = await generateInsightCandidates({
        input: input.input,
        snapshot: input.snapshot,
      });

      return candidates.map(candidate =>
        candidate.notificationKind === "weekly_digest"
          ? buildManualWeeklyAnalysisCandidate(candidate, {
              hasMovement: params.hasMovement,
              actionKey: params.actionKey,
            })
          : candidate
      );
    },
  };
}

export type WeeklyAnalysisFollowupGenerationMode = "ai" | "fallback";

export type WeeklyAnalysisFollowupComposition = {
  payloads: NotificationPayload[];
  generationMode: WeeklyAnalysisFollowupGenerationMode;
  fallbackReason?: ComposerFallbackReason;
};

export async function buildWeeklyAnalysisPayloadsForPeriod(params: {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
  hasMovement: boolean;
  actionKey: string;
  composerDeps?: NotificationComposerDeps;
}): Promise<WeeklyAnalysisFollowupComposition> {
  let observedFallbackReason: ComposerFallbackReason | undefined;
  const renderPayloads = createNotificationPayloadRenderer({
    ...params.composerDeps,
    styleProfile: "weekly_analysis_followup",
    captureException(error, context) {
      const fallbackReason = readFallbackReasonFromContext(context);
      if (fallbackReason) {
        observedFallbackReason = fallbackReason;
      }

      params.composerDeps?.captureException?.(error, context);
    },
    logger: params.composerDeps?.logger ?? buildSilentLogger(),
  });
  const selectedCandidates = (
    await buildManualInsightGenerator({
      hasMovement: params.hasMovement,
      actionKey: params.actionKey,
    }).generateCandidates({
      input: params.input,
      snapshot: params.snapshot,
    })
  )
    .filter(candidate => candidate.notificationKind === "weekly_digest")
    .slice(0, 1);

  const payloads = await renderPayloads.renderPayloads({
    input: params.input,
    snapshot: params.snapshot,
    selectedCandidates,
  });

  return {
    payloads,
    generationMode: observedFallbackReason ? "fallback" : "ai",
    ...(observedFallbackReason
      ? { fallbackReason: observedFallbackReason }
      : {}),
  };
}

function normalizeMessageText(value: string): string {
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

function truncateCompactLine(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  const preserved = Math.max(0, maxChars - 1);
  const compact = value
    .slice(0, preserved)
    .replace(/\s+\S*$/, "")
    .trimEnd();
  if (compact.length === 0) {
    return "…";
  }

  return `${compact}…`;
}

function clampWeeklyAnalysisMessage(params: {
  lines: string[];
  summaryLine: string;
}): string {
  const { lines, summaryLine } = params;
  const compactLines = [...lines];
  let rendered = compactLines.join("\n");
  if (rendered.length <= WEEKLY_ANALYSIS_MAX_TEXT_CHARS) {
    return rendered;
  }

  const highlightIndices = compactLines
    .map((line, index) => ({ line, index }))
    .filter(item => item.line.startsWith("• "))
    .map(item => item.index)
    .reverse();

  for (const highlightIndex of highlightIndices) {
    compactLines.splice(highlightIndex, 1);
    rendered = compactLines.join("\n");
    if (rendered.length <= WEEKLY_ANALYSIS_MAX_TEXT_CHARS) {
      return rendered;
    }
  }

  const summaryIndex = compactLines.findIndex(line => line === summaryLine);
  if (summaryIndex >= 0) {
    const staticLength =
      compactLines.join("\n").length - compactLines[summaryIndex].length;
    const remainingForSummary =
      WEEKLY_ANALYSIS_MAX_TEXT_CHARS - staticLength - 1; /* newline budget */
    compactLines[summaryIndex] = truncateCompactLine(
      compactLines[summaryIndex],
      Math.max(20, remainingForSummary)
    );
  }

  rendered = compactLines.join("\n");
  if (rendered.length <= WEEKLY_ANALYSIS_MAX_TEXT_CHARS) {
    return rendered;
  }

  return truncateCompactLine(rendered, WEEKLY_ANALYSIS_MAX_TEXT_CHARS);
}

function pickVariant(seed: string, options: string[]): string {
  const value = Array.from(seed).reduce(
    (acc, char) => acc + char.charCodeAt(0),
    0
  );
  return options[value % options.length] ?? options[0]!;
}

function buildMotivationalClosing(payload: NotificationPayload): string {
  const allText = [
    payload.content.summary,
    ...payload.content.highlights.map(item => item.text),
  ]
    .join(" ")
    .toLowerCase();
  const seed = payload.metadata.candidateId;

  if (allText.includes("invest")) {
    return pickVariant(seed, [
      "Boa decisão em investir na semana. Isso fortalece seu futuro financeiro. 🚀",
      "Investir nessa semana foi um ótimo passo. Constância faz diferença. 🌱",
      "Muito bom ver investimento na semana. Esse hábito tende a render no longo prazo. 📈",
    ]);
  }

  if (
    allText.includes("abaixo do seu padrão") ||
    allText.includes("gastou menos") ||
    allText.includes("reduz")
  ) {
    return pickVariant(seed, [
      "Mandou bem em gastar menos nessa semana. Vale comemorar esse progresso! 🎉",
      "Ótimo controle nessa semana. Esses avanços consistentes contam muito. 👏",
      "Parabéns pela redução de gastos. Pequenas vitórias assim acumulam rápido. ✅",
    ]);
  }

  if (allText.includes("acima do seu padrão")) {
    return pickVariant(seed, [
      "Tudo bem ter uma semana de gasto maior; só cuide para isso não virar hábito. 💛",
      "Sem culpa por uma semana mais cara. O importante é recalibrar para frente. 🤝",
      "Semana mais pesada acontece. Ajustando aos poucos, você retoma o ritmo. 🌿",
    ]);
  }

  return pickVariant(seed, [
    "Você está evoluindo semana a semana. Conte comigo no próximo ciclo. ✨",
    "Vamos em frente: consistência simples costuma trazer bons resultados. 🙌",
    "Siga com esse acompanhamento semanal; ele ajuda muito nas decisões. 💡",
  ]);
}

export function buildWeeklyAnalysisFollowupText(
  payload: NotificationPayload
): string {
  const highlights = payload.content.highlights
    .slice(0, WEEKLY_ANALYSIS_MAX_HIGHLIGHTS)
    .map(highlight => `• ${normalizeMessageText(highlight.text)}`);

  const intro =
    payload.content.title === "Sem movimentações nesta semana"
      ? "🌿 Aqui vai sua atualização da semana."
      : "📊 Sua análise semanal está pronta.";

  const fixedTitle = `Análise de ${formatIsoDate(payload.period.startAt)} a ${formatIsoDate(payload.period.endAt)}`;

  const normalizedSummary = normalizeMessageText(payload.content.summary);
  return clampWeeklyAnalysisMessage({
    lines: [
      intro,
      fixedTitle,
      normalizedSummary,
      ...highlights,
      buildMotivationalClosing(payload),
    ],
    summaryLine: normalizedSummary,
  });
}
