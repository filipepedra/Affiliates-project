/** @jest-environment node */

import type {
  InsightCandidate,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";
import {
  defaultCandidateGeneratorRegistry,
  generateInsightCandidates,
} from "./registry";

function buildInput(): NotificationRunInput {
  return {
    userId: "user-1",
    trigger: "scheduled",
    dryRun: false,
    maxNotifications: 1,
    period: {
      kind: "calendar_week",
      startAt: "2026-02-15T00:00:00.000Z",
      endAt: "2026-02-21T23:59:59.999Z",
    },
    idempotency: {
      runId: "run-1",
      idempotencyKey: "notif:user-1:2026-W08",
      periodKey: "2026-W08",
    },
  };
}

function buildSnapshot(): NotificationSnapshot {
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
          value: 80_000,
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
          value: 60_000,
        },
        {
          key: "net_cashflow",
          label: "Net cashflow",
          unit: "currency_cents",
          value: 20_000,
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
  };
}

function fakeCandidate(id: string): InsightCandidate {
  const period = buildInput().period;
  return {
    id,
    notificationKind: "weekly_summary",
    tags: ["weekly_summary", "cashflow", "calendar_week"],
    theme: "cashflow",
    period,
    score: { relevance: 0.7, confidence: 0.8, priority: 0.6, total: 0.7 },
    priority: 60,
    confidence: 0.8,
    reasoningSummary: "summary",
    evidence: [],
    eligible: true,
    contentBrief: {
      headlineAngle: "weekly_summary_cashflow_focus",
      keyFacts: ["income_cents=80000"],
      suggestedHighlights: [{ text: "highlight" }],
    },
  };
}

describe("generateInsightCandidates", () => {
  it("executes registry in stable order and flattens outputs while filtering null", async () => {
    const input = buildInput();
    const snapshot = buildSnapshot();

    const candidates = await generateInsightCandidates({
      input,
      snapshot,
      registry: [
        {
          kind: "first",
          generate: () => [fakeCandidate("cand-1"), fakeCandidate("cand-2")],
        },
        {
          kind: "second",
          generate: () => null,
        },
        {
          kind: "third",
          generate: () => fakeCandidate("cand-3"),
        },
      ],
    });

    expect(candidates.map(candidate => candidate.id)).toEqual([
      "cand-1",
      "cand-2",
      "cand-3",
    ]);
  });

  it("continues after a generator failure and keeps deterministic output order", async () => {
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const candidates = await generateInsightCandidates({
        input: buildInput(),
        snapshot: buildSnapshot(),
        registry: [
          {
            kind: "first",
            generate: async () => fakeCandidate("cand-1"),
          },
          {
            kind: "broken",
            generate: async () => {
              throw new Error("generator failed");
            },
          },
          {
            kind: "third",
            generate: async () => [
              fakeCandidate("cand-2"),
              fakeCandidate("cand-3"),
            ],
          },
        ],
      });

      expect(candidates.map(candidate => candidate.id)).toEqual([
        "cand-1",
        "cand-2",
        "cand-3",
      ]);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        '[generateInsightCandidates] generator "broken" failed',
        expect.any(Error)
      );
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("uses default registry and returns weekly_summary candidate", async () => {
    const candidates = await generateInsightCandidates({
      input: buildInput(),
      snapshot: buildSnapshot(),
    });

    expect(defaultCandidateGeneratorRegistry).toHaveLength(1);
    expect(defaultCandidateGeneratorRegistry[0]?.kind).toBe("weekly_summary");
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.notificationKind).toBe("weekly_summary");
  });

  it("passes input and snapshot to generators", async () => {
    const input = buildInput();
    const snapshot = buildSnapshot();
    const generate = jest.fn().mockReturnValue(fakeCandidate("cand-a"));

    await generateInsightCandidates({
      input,
      snapshot,
      registry: [{ kind: "custom", generate }],
    });

    expect(generate).toHaveBeenCalledWith({ input, snapshot });
  });
});
