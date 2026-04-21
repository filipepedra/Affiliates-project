/** @jest-environment node */

import {
  buildWeeklyAnalysisFollowupText,
  buildWeeklyAnalysisQuickReplyActionKey,
  parseWeeklyAnalysisQuickReplyActionKey,
} from "./weekly-analysis-flow";
import type { NotificationPayload } from "../contracts";

describe("weekly-analysis-flow helpers", () => {
  it("builds and parses the quick reply action key with the period key", () => {
    const actionKey = buildWeeklyAnalysisQuickReplyActionKey("2026-04-13");

    expect(actionKey).toBe("open_weekly_analysis:2026-04-13");
    expect(parseWeeklyAnalysisQuickReplyActionKey(actionKey)).toEqual({
      periodKey: "2026-04-13",
    });
    expect(
      parseWeeklyAnalysisQuickReplyActionKey("open_weekly_analysis")
    ).toBeNull();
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
    expect(text).toContain("Sem movimentações nesta semana");
    expect(text).toContain(
      "Não houve movimentações nas suas contas neste período."
    );
  });
});
