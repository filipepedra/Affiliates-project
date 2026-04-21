import {
  createNotificationPayloadRenderer,
  generateInsightCandidates,
  type InsightCandidate,
  type NotificationPayload,
  type NotificationRunInput,
  type NotificationSnapshot,
} from "@/lib/notifications";
import type { WeeklySnapshotPeriod } from "@/lib/notifications/weekly-snapshot";

const QUICK_REPLY_PREFIX = "open_weekly_analysis" as const;
const QUICK_REPLY_LABEL = "Ver análise" as const;

function buildNoisySilentLogger(): {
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
  return `${QUICK_REPLY_PREFIX}:${periodKey}`;
}

export function parseWeeklyAnalysisQuickReplyActionKey(actionKey: string): {
  periodKey: string;
} | null {
  const match = actionKey.match(/^open_weekly_analysis:(\d{4}-\d{2}-\d{2})$/);
  if (!match?.[1]) {
    return null;
  }

  return {
    periodKey: match[1],
  };
}

function createManualFallbackPayloadRenderer() {
  return createNotificationPayloadRenderer({
    invokeModel: async () => {
      throw new Error("Manual weekly analysis flow uses fallback rendering.");
    },
    captureException: () => undefined,
    logger: buildNoisySilentLogger(),
  });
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

export async function buildWeeklyAnalysisPayloadsForPeriod(params: {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
  hasMovement: boolean;
  actionKey: string;
}): Promise<NotificationPayload[]> {
  const renderPayloads = createManualFallbackPayloadRenderer();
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

  return renderPayloads.renderPayloads({
    input: params.input,
    snapshot: params.snapshot,
    selectedCandidates,
  });
}

function normalizeMessageText(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function buildWeeklyAnalysisFollowupText(
  payload: NotificationPayload
): string {
  const highlights = payload.content.highlights
    .slice(0, 3)
    .map(highlight => `• ${normalizeMessageText(highlight.text)}`);

  const intro =
    payload.content.title === "Sem movimentações nesta semana"
      ? "🌿 Aqui está a atualização da sua semana."
      : "📊 Sua análise semanal está pronta.";

  return [
    intro,
    "",
    normalizeMessageText(payload.content.title),
    normalizeMessageText(payload.content.summary),
    ...highlights,
    "",
    "Se quiser, eu sigo acompanhando a próxima semana por aqui. ✨",
  ]
    .filter(line => line !== "")
    .join("\n");
}
