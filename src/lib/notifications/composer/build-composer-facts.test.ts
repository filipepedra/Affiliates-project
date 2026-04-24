/** @jest-environment node */

import type { InsightCandidate, NotificationSnapshot } from "../contracts";
import { buildComposerFacts } from "./build-composer-facts";

function buildSnapshot(params: {
  currentCategoryAmount: number;
  previousCategoryAmount?: number;
  incomeCents?: number;
}): NotificationSnapshot {
  return {
    userId: "user-1",
    generatedAt: "2026-03-01T01:00:00.000Z",
    schemaVersion: "1",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T00:00:00-03:00",
      endAt: "2026-02-28T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
    },
    income: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_income",
          label: "Receitas",
          unit: "currency_cents",
          value: params.incomeCents ?? 0,
        },
      ],
      breakdowns: [],
    },
    expenses: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_expenses",
          label: "Despesas",
          unit: "currency_cents",
          value: 180000,
        },
      ],
      breakdowns: [
        {
          key: "largest_expense_category",
          label: "Maior categoria",
          items: [
            {
              key: "food",
              label: "Alimentação",
              amount: params.currentCategoryAmount,
              rank: 1,
            },
          ],
        },
        {
          key: "expense_categories_all_previous_week",
          label: "Categorias semana anterior",
          items:
            params.previousCategoryAmount == null
              ? []
              : [
                  {
                    key: "food",
                    label: "Alimentação",
                    amount: params.previousCategoryAmount,
                    rank: 1,
                  },
                ],
        },
      ],
    },
  };
}

function buildCandidate(notificationKind = "weekly_digest"): InsightCandidate {
  return {
    id: "candidate-1",
    notificationKind,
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
    reasoningSummary: "Resumo",
    evidence: [],
    eligible: true,
    contentBrief: {
      headlineAngle: "weekly_digest_expenses_focus",
      keyFacts: [],
      suggestedHighlights: [{ text: "Highlight" }],
    },
  };
}

describe("buildComposerFacts weekly-analysis derived facts", () => {
  it("emits weekly_analysis prompt facts only for weekly_digest", () => {
    const commonParams = {
      input: {
        userId: "user-1",
        trigger: "manual" as const,
        dryRun: false,
        maxNotifications: 1,
        period: {
          kind: "calendar_week" as const,
          startAt: "2026-02-22T00:00:00-03:00",
          endAt: "2026-02-28T23:59:59-03:00",
          weekDefinition: "monday_to_sunday" as const,
        },
        idempotency: {
          runId: "run-1",
          idempotencyKey: "idempotency-1",
          periodKey: "2026-02-22",
        },
      },
      snapshot: buildSnapshot({
        currentCategoryAmount: 10000,
        previousCategoryAmount: 10000,
        incomeCents: 200000,
      }),
    };

    const weeklyFacts = buildComposerFacts({
      ...commonParams,
      candidate: buildCandidate("weekly_digest"),
    });
    expect(
      weeklyFacts.promptFacts.some(f => f.startsWith("weekly_analysis."))
    ).toBe(true);

    const nonWeeklyFacts = buildComposerFacts({
      ...commonParams,
      candidate: buildCandidate("other_notification_kind"),
    });
    expect(
      nonWeeklyFacts.promptFacts.some(f => f.startsWith("weekly_analysis."))
    ).toBe(false);
  });

  it("classifies largest-expense commonness using previous-week ratio thresholds", () => {
    const input = {
      userId: "user-1",
      trigger: "manual" as const,
      dryRun: false,
      maxNotifications: 1,
      period: {
        kind: "calendar_week" as const,
        startAt: "2026-02-22T00:00:00-03:00",
        endAt: "2026-02-28T23:59:59-03:00",
        weekDefinition: "monday_to_sunday" as const,
      },
      idempotency: {
        runId: "run-1",
        idempotencyKey: "idempotency-1",
        periodKey: "2026-02-22",
      },
    };

    const common = buildComposerFacts({
      input,
      snapshot: buildSnapshot({
        currentCategoryAmount: 10000,
        previousCategoryAmount: 10000,
      }),
      candidate: buildCandidate(),
    });
    expect(common.weeklyAnalysis.largestExpenseCategoryCommonness).toBe("common");

    const higher = buildComposerFacts({
      input,
      snapshot: buildSnapshot({
        currentCategoryAmount: 13000,
        previousCategoryAmount: 10000,
      }),
      candidate: buildCandidate(),
    });
    expect(higher.weeklyAnalysis.largestExpenseCategoryCommonness).toBe(
      "higher_than_usual"
    );

    const lower = buildComposerFacts({
      input,
      snapshot: buildSnapshot({
        currentCategoryAmount: 7000,
        previousCategoryAmount: 10000,
      }),
      candidate: buildCandidate(),
    });
    expect(lower.weeklyAnalysis.largestExpenseCategoryCommonness).toBe(
      "lower_than_usual"
    );
  });
});
