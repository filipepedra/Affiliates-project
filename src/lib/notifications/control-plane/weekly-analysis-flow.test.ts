/** @jest-environment node */

import {
  buildWeeklyAnalysisFollowupText,
  buildWeeklyAnalysisQuickReplyActionKey,
  mapWeeklyAnalysisFallbackFailureClass,
  parseWeeklyAnalysisQuickReplyActionKey,
} from "./weekly-analysis-flow";
import type { NotificationPayload } from "../contracts";

describe("weekly-analysis-flow helpers", () => {
  it("builds the quick reply action key from a YYYY-MM-DD week ref", () => {
    const actionKey = buildWeeklyAnalysisQuickReplyActionKey("2026-04-13");

    expect(actionKey).toBe("open_weekly_analysis:2026-04-13");
  });

  it("parses a valid YYYY-MM-DD action key", () => {
    expect(
      parseWeeklyAnalysisQuickReplyActionKey("open_weekly_analysis:2026-04-13")
    ).toEqual({ periodKey: "2026-04-13" });
  });

  it("returns null for a bare prefix without a week ref suffix", () => {
    expect(
      parseWeeklyAnalysisQuickReplyActionKey("open_weekly_analysis")
    ).toBeNull();
  });

  it("returns null for an ISO-week format action key", () => {
    expect(
      parseWeeklyAnalysisQuickReplyActionKey("open_weekly_analysis:2026-W17")
    ).toBeNull();
  });

  it("throws when building an action key with a non-YYYY-MM-DD period key", () => {
    expect(() =>
      buildWeeklyAnalysisQuickReplyActionKey("2026-W17")
    ).toThrow('periodKey must be YYYY-MM-DD, got "2026-W17"');
    expect(() =>
      buildWeeklyAnalysisQuickReplyActionKey("invalid")
    ).toThrow();
  });

  it("renders a friendly follow-up message from the payload", () => {
    const payload: NotificationPayload = {
      id: "payload-1",
      notificationKind: "weekly_digest",
      period: {
        kind: "calendar_week",
        weekDefinition: "monday_to_sunday",
        startAt: "2026-04-13T03:00:00.000Z",
        endAt: "2026-04-20T02:59:59.999Z",
      },
      content: {
        title: "Sem movimentações nesta semana",
        summary:
          "Não houve movimentações nas suas contas em 13/04/2026 a 19/04/2026.",
        highlights: [
          {
            text: "Não houve movimentações nas suas contas neste período.",
          },
        ],
        locale: "pt-BR",
      },
      metadata: {
        priority: 1,
        candidateId: "candidate-1",
        dedupeKey: "dedupe-1",
        idempotencyKey: "idempotency-1",
      },
    };

    const text = buildWeeklyAnalysisFollowupText(payload);

    expect(text).toContain("🌿");
    expect(text).toContain("Análise de 13/04/2026 a 20/04/2026");
    expect(text).toContain(
      "Não houve movimentações nas suas contas neste período."
    );
  });

  it("enforces max three highlights in follow-up text", () => {
    const payload: NotificationPayload = {
      id: "payload-2",
      notificationKind: "weekly_digest",
      period: {
        kind: "calendar_week",
        weekDefinition: "monday_to_sunday",
        startAt: "2026-04-13T03:00:00.000Z",
        endAt: "2026-04-20T02:59:59.999Z",
      },
      content: {
        title: "Resumo semanal",
        summary: "Semana com movimentações relevantes em despesas e receitas.",
        highlights: [
          { text: "Highlight 1" },
          { text: "Highlight 2" },
          { text: "Highlight 3" },
          { text: "Highlight 4" },
        ],
        locale: "pt-BR",
      },
      metadata: {
        priority: 1,
        candidateId: "candidate-2",
        dedupeKey: "dedupe-2",
        idempotencyKey: "idempotency-2",
      },
    };

    const text = buildWeeklyAnalysisFollowupText(payload);
    const highlightLines = text
      .split("\n")
      .filter(line => line.startsWith("• "));

    expect(highlightLines).toHaveLength(3);
    expect(text).not.toContain("Highlight 4");
  });

  it("clamps follow-up text to 450 chars deterministically", () => {
    const payload: NotificationPayload = {
      id: "payload-3",
      notificationKind: "weekly_digest",
      period: {
        kind: "calendar_week",
        weekDefinition: "monday_to_sunday",
        startAt: "2026-04-13T03:00:00.000Z",
        endAt: "2026-04-20T02:59:59.999Z",
      },
      content: {
        title: "Resumo semanal com bastante detalhe",
        summary:
          "Resumo muito longo ".repeat(30) +
          "para validar comportamento de truncamento controlado.",
        highlights: [
          { text: "Primeiro destaque extremamente detalhado ".repeat(8) },
          { text: "Segundo destaque extremamente detalhado ".repeat(8) },
          { text: "Terceiro destaque extremamente detalhado ".repeat(8) },
        ],
        locale: "pt-BR",
      },
      metadata: {
        priority: 1,
        candidateId: "candidate-3",
        dedupeKey: "dedupe-3",
        idempotencyKey: "idempotency-3",
      },
    };

    const first = buildWeeklyAnalysisFollowupText(payload);
    const second = buildWeeklyAnalysisFollowupText(payload);

    expect(first.length).toBeLessThanOrEqual(450);
    expect(first).toEqual(second);
  });

  it("maps fallback reason to sentry failure class with expected aliases", () => {
    expect(mapWeeklyAnalysisFallbackFailureClass("timeout")).toBe("timeout");
    expect(mapWeeklyAnalysisFallbackFailureClass("provider_error")).toBe(
      "provider_error"
    );
    expect(mapWeeklyAnalysisFallbackFailureClass("schema_invalid")).toBe(
      "schema_invalid"
    );
    expect(mapWeeklyAnalysisFallbackFailureClass("invalid_json")).toBe(
      "invalid_json"
    );
    expect(mapWeeklyAnalysisFallbackFailureClass("numeric_guard")).toBe(
      "numeric_guard_failed"
    );
    expect(
      mapWeeklyAnalysisFallbackFailureClass("facts_construction")
    ).toBe("unknown");
  });
});
