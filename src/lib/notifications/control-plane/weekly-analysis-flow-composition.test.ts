/** @jest-environment node */

const mockGenerateInsightCandidates = jest.fn();
const mockCreateNotificationPayloadRenderer = jest.fn();

jest.mock("@/lib/notifications", () => ({
  generateInsightCandidates: (...args: unknown[]) =>
    mockGenerateInsightCandidates(...args),
  createNotificationPayloadRenderer: (...args: unknown[]) =>
    mockCreateNotificationPayloadRenderer(...args),
}));

import type { InsightCandidate, NotificationPayload } from "@/lib/notifications";
import {
  buildWeeklyAnalysisPayloadsForPeriod,
  type WeeklyAnalysisFollowupComposition,
} from "./weekly-analysis-flow";

function buildCandidate(): InsightCandidate {
  return {
    id: "candidate-1",
    notificationKind: "weekly_digest",
    tags: ["weekly_digest"],
    theme: "expenses",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T00:00:00-03:00",
      endAt: "2026-02-28T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
    },
    score: {
      relevance: 0.8,
      confidence: 0.9,
      priority: 0.7,
      total: 0.8,
    },
    priority: 70,
    confidence: 0.9,
    reasoningSummary: "summary",
    evidence: [],
    eligible: true,
    contentBrief: {
      headlineAngle: "weekly_digest_expenses_focus",
      keyFacts: [],
      suggestedHighlights: [{ text: "Highlight" }],
      ctaIntent: {
        label: "Ver análise",
        actionKey: "open_weekly_analysis:2026-02-22",
      },
    },
  };
}

function buildPayload(): NotificationPayload {
  return {
    id: "payload-1",
    notificationKind: "weekly_digest",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T00:00:00-03:00",
      endAt: "2026-02-28T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
      label: "22-28 fev 2026",
    },
    content: {
      title: "Resumo",
      summary: "Resumo da semana",
      highlights: [{ text: "Destaque" }],
      locale: "pt-BR",
    },
    metadata: {
      priority: 70,
      candidateId: "candidate-1",
      dedupeKey: "d1",
      idempotencyKey: "i1",
    },
  };
}

describe("buildWeeklyAnalysisPayloadsForPeriod composition envelope", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGenerateInsightCandidates.mockResolvedValue([buildCandidate()]);
  });

  it("returns generationMode ai when composer does not emit fallback reason", async () => {
    mockCreateNotificationPayloadRenderer.mockImplementation(() => ({
      renderPayloads: async () => [buildPayload()],
    }));

    const result = (await buildWeeklyAnalysisPayloadsForPeriod({
      input: {
        userId: "user-1",
        trigger: "manual",
        dryRun: false,
        maxNotifications: 1,
        period: {
          kind: "calendar_week",
          startAt: "2026-02-22T00:00:00-03:00",
          endAt: "2026-02-28T23:59:59-03:00",
          weekDefinition: "monday_to_sunday",
        },
        idempotency: {
          runId: "run-1",
          idempotencyKey: "idempotency-1",
          periodKey: "2026-02-22",
        },
      },
      snapshot: {
        userId: "user-1",
        generatedAt: "2026-03-01T01:00:00.000Z",
        schemaVersion: "1",
        period: {
          kind: "calendar_week",
          startAt: "2026-02-22T00:00:00-03:00",
          endAt: "2026-02-28T23:59:59-03:00",
          weekDefinition: "monday_to_sunday",
        },
        income: { status: "available", summaryMetrics: [] },
        expenses: { status: "available", summaryMetrics: [] },
      },
      hasMovement: true,
      actionKey: "open_weekly_analysis:2026-02-22",
    })) as WeeklyAnalysisFollowupComposition;

    expect(result.generationMode).toBe("ai");
    expect(result.fallbackReason).toBeUndefined();
    expect(result.payloads).toHaveLength(1);
  });

  it("returns generationMode fallback and fallbackReason when composer emits fallback reason", async () => {
    mockCreateNotificationPayloadRenderer.mockImplementation(
      (deps: { captureException?: (e: unknown, ctx: Record<string, unknown>) => void }) => ({
        renderPayloads: async () => {
          deps.captureException?.(new Error("provider failed"), {
            extra: { fallbackReason: "provider_error" },
          });
          return [buildPayload()];
        },
      })
    );

    const result = await buildWeeklyAnalysisPayloadsForPeriod({
      input: {
        userId: "user-1",
        trigger: "manual",
        dryRun: false,
        maxNotifications: 1,
        period: {
          kind: "calendar_week",
          startAt: "2026-02-22T00:00:00-03:00",
          endAt: "2026-02-28T23:59:59-03:00",
          weekDefinition: "monday_to_sunday",
        },
        idempotency: {
          runId: "run-1",
          idempotencyKey: "idempotency-1",
          periodKey: "2026-02-22",
        },
      },
      snapshot: {
        userId: "user-1",
        generatedAt: "2026-03-01T01:00:00.000Z",
        schemaVersion: "1",
        period: {
          kind: "calendar_week",
          startAt: "2026-02-22T00:00:00-03:00",
          endAt: "2026-02-28T23:59:59-03:00",
          weekDefinition: "monday_to_sunday",
        },
        income: { status: "available", summaryMetrics: [] },
        expenses: { status: "available", summaryMetrics: [] },
      },
      hasMovement: true,
      actionKey: "open_weekly_analysis:2026-02-22",
    });

    expect(result.generationMode).toBe("fallback");
    expect(result.fallbackReason).toBe("provider_error");
  });
});
