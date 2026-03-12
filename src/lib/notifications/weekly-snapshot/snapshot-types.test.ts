import type {
  NotificationSnapshot,
  NotificationSnapshotSection,
} from "../contracts";

import type { WeeklySnapshot } from "./snapshot-types";

describe("WeeklySnapshot type compatibility", () => {
  it("builds a weekly-specialized snapshot assignable to the generic snapshot contract", () => {
    const section: NotificationSnapshotSection = {
      status: "available",
      summaryMetrics: [],
    };

    const weeklySnapshot: WeeklySnapshot = {
      userId: "user_123",
      generatedAt: "2026-02-26T15:00:00.000Z",
      schemaVersion: "1",
      period: {
        kind: "calendar_week",
        weekDefinition: "sunday_to_saturday",
        timezone: "America/Sao_Paulo",
        weekRef: "2026-02-15",
        startAt: "2026-02-15T00:00:00.000-03:00",
        endAt: "2026-02-21T23:59:59.999-03:00",
      },
      income: section,
      expenses: section,
    };

    const genericSnapshot: NotificationSnapshot = weeklySnapshot;

    expect(weeklySnapshot.period.weekRef).toBe("2026-02-15");
    expect(genericSnapshot.period.kind).toBe("calendar_week");
    expect(genericSnapshot.period.startAt).toBe(
      "2026-02-15T00:00:00.000-03:00"
    );
  });
});
