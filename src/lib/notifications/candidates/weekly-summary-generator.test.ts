/** @jest-environment node */

import type { NotificationRunInput, NotificationSnapshot } from "../contracts";
import { generateWeeklySummaryCandidate } from "./weekly-summary-generator";

function buildInput(periodKey = "2026-W08"): NotificationRunInput {
  return {
    userId: "user-1",
    trigger: "scheduled",
    dryRun: false,
    maxNotifications: 1,
    period: {
      kind: "calendar_week",
      startAt: "2026-02-15T00:00:00.000Z",
      endAt: "2026-02-21T23:59:59.999Z",
      weekDefinition: "sunday_to_saturday",
      label: "15-21 Feb 2026",
    },
    idempotency: {
      runId: "run-1",
      idempotencyKey: `notif:user-1:${periodKey}`,
      periodKey,
    },
  };
}

function buildSnapshot(
  overrides?: Partial<NotificationSnapshot>
): NotificationSnapshot {
  return {
    userId: "user-1",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-15T00:00:00.000Z",
      endAt: "2026-02-21T23:59:59.999Z",
      weekDefinition: "sunday_to_saturday",
    },
    generatedAt: "2026-02-22T01:00:00.000Z",
    schemaVersion: "1",
    income: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_income",
          label: "Total income",
          unit: "currency_cents",
          value: 120_000,
          previousValue: 110_000,
          delta: 10_000,
          deltaPercent: 0.0909,
        },
      ],
    },
    expenses: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_expenses",
          label: "Total expenses",
          unit: "currency_cents",
          value: 98_000,
          previousValue: 80_000,
          delta: 18_000,
          deltaPercent: 0.225,
        },
        {
          key: "net_cashflow",
          label: "Net cashflow",
          unit: "currency_cents",
          value: 22_000,
          previousValue: 30_000,
          delta: -8_000,
          deltaPercent: -0.266,
        },
      ],
      breakdowns: [
        {
          key: "largest_expense_category",
          label: "Largest expense category",
          items: [
            {
              key: "food:extra=data",
              label: "Food",
              amount: 35_000,
              share: 0.35,
              rank: 1,
            },
          ],
        },
      ],
    },
    ...overrides,
  };
}

describe("generateWeeklySummaryCandidate", () => {
  it("generates an eligible weekly_summary candidate with score, evidence, keyFacts, and tags", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot(),
    });

    expect(candidate.notificationKind).toBe("weekly_summary");
    expect(candidate.eligible).toBe(true);
    expect(candidate.score.total).toBeGreaterThan(0);
    expect(candidate.priority).toBe(Math.round(candidate.score.priority * 100));
    expect(candidate.reasoningSummary.length).toBeGreaterThan(0);
    expect(candidate.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sectionKey: "income",
          metricKey: "total_income",
        }),
        expect.objectContaining({
          sectionKey: "expenses",
          metricKey: "total_expenses",
        }),
        expect.objectContaining({
          breakdownKey: "largest_expense_category",
          breakdownItemKey: "food:extra=data",
        }),
      ])
    );
    expect(candidate.contentBrief.keyFacts).toEqual(
      expect.arrayContaining([
        "income_cents=120000",
        "expenses_cents=98000",
        "net_cashflow_cents=22000",
        "largest_expense_category=food_extra_data:35000",
      ])
    );
    expect(candidate.tags).toEqual([
      "weekly_summary",
      candidate.theme,
      "calendar_week",
    ]);
  });

  it("returns a stable candidate shape for weekly_summary", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot(),
    });

    expect(Object.keys(candidate).sort()).toEqual([
      "confidence",
      "contentBrief",
      "eligible",
      "evidence",
      "id",
      "notificationKind",
      "period",
      "priority",
      "reasoningSummary",
      "score",
      "tags",
      "theme",
    ]);
    expect(candidate.contentBrief.headlineAngle).toMatch(/^weekly_summary_/);
    expect(candidate.contentBrief.suggestedHighlights).toHaveLength(1);
  });

  it("sets eligible=false with suppression reason when snapshot sections are unavailable", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot({
        income: {
          status: "unavailable",
          summaryMetrics: [],
        },
      }),
    });

    expect(candidate.eligible).toBe(false);
    expect(candidate.suppressionReasons).toEqual([
      "income_section_unavailable",
      "missing_summary_metrics",
    ]);
  });

  it("sets eligible=false when the expenses section is unavailable", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot({
        expenses: {
          status: "unavailable",
          summaryMetrics: [],
        },
      }),
    });

    expect(candidate.eligible).toBe(false);
    expect(candidate.suppressionReasons).toEqual([
      "expenses_section_unavailable",
      "missing_summary_metrics",
    ]);
  });

  it("sets eligible=false with suppression reason when there is no meaningful weekly signal", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot({
        income: {
          status: "available",
          summaryMetrics: [
            {
              key: "total_income",
              label: "Total income",
              unit: "currency_cents",
              value: 0,
              previousValue: 0,
              delta: 0,
              deltaPercent: null,
            },
          ],
        },
        expenses: {
          status: "available",
          summaryMetrics: [
            {
              key: "total_expenses",
              label: "Total expenses",
              unit: "currency_cents",
              value: 0,
              previousValue: 0,
              delta: 0,
              deltaPercent: null,
            },
            {
              key: "net_cashflow",
              label: "Net cashflow",
              unit: "currency_cents",
              value: 0,
              previousValue: 0,
              delta: 0,
              deltaPercent: null,
            },
          ],
          breakdowns: [
            {
              key: "largest_expense_category",
              label: "Largest expense category",
              items: [],
            },
          ],
        },
      }),
    });

    expect(candidate.eligible).toBe(false);
    expect(candidate.suppressionReasons).toEqual(
      expect.arrayContaining(["no_meaningful_weekly_signal"])
    );
    expect(candidate.contentBrief.keyFacts).toEqual([]);
    expect(candidate.evidence).toEqual([]);
  });

  it("uses the expenses theme when expenses are more than 5 percent above income", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot({
        income: {
          status: "available",
          summaryMetrics: [
            {
              key: "total_income",
              label: "Total income",
              unit: "currency_cents",
              value: 100_000,
              previousValue: 90_000,
              delta: 10_000,
              deltaPercent: 0.111,
            },
          ],
        },
        expenses: {
          status: "available",
          summaryMetrics: [
            {
              key: "total_expenses",
              label: "Total expenses",
              unit: "currency_cents",
              value: 110_000,
              previousValue: 90_000,
              delta: 20_000,
              deltaPercent: 0.222,
            },
            {
              key: "net_cashflow",
              label: "Net cashflow",
              unit: "currency_cents",
              value: -10_000,
              previousValue: 0,
              delta: -10_000,
              deltaPercent: null,
            },
          ],
          breakdowns: [
            {
              key: "largest_expense_category",
              label: "Largest expense category",
              items: [],
            },
          ],
        },
      }),
    });

    expect(candidate.theme).toBe("expenses");
    expect(candidate.contentBrief.headlineAngle).toBe(
      "weekly_summary_expenses_focus"
    );
  });

  it("uses the negative net fallback when expenses are close to income", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput(),
      snapshot: buildSnapshot({
        income: {
          status: "available",
          summaryMetrics: [
            {
              key: "total_income",
              label: "Total income",
              unit: "currency_cents",
              value: 100_000,
              previousValue: 95_000,
              delta: 5_000,
              deltaPercent: 0.053,
            },
          ],
        },
        expenses: {
          status: "available",
          summaryMetrics: [
            {
              key: "total_expenses",
              label: "Total expenses",
              unit: "currency_cents",
              value: 104_000,
              previousValue: 100_000,
              delta: 4_000,
              deltaPercent: 0.04,
            },
            {
              key: "net_cashflow",
              label: "Net cashflow",
              unit: "currency_cents",
              value: -4_000,
              previousValue: -5_000,
              delta: 1_000,
              deltaPercent: 0.2,
            },
          ],
          breakdowns: [
            {
              key: "largest_expense_category",
              label: "Largest expense category",
              items: [],
            },
          ],
        },
      }),
    });

    expect(candidate.theme).toBe("expenses");
    expect(candidate.contentBrief.headlineAngle).toBe(
      "weekly_summary_expenses_focus"
    );
  });

  it("builds deterministic id and never uses weekly_digest as notification kind", () => {
    const candidate = generateWeeklySummaryCandidate({
      input: buildInput("2026-W09"),
      snapshot: buildSnapshot(),
    });

    expect(candidate.id).toBe("weekly_summary:user-1:2026-W09");
    expect(candidate.notificationKind).toBe("weekly_summary");
    expect(candidate.notificationKind).not.toBe("weekly_digest");
    expect(candidate.tags).toContain("weekly_summary");
  });
});
