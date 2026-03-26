/** @jest-environment node */

import type {
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "@/lib/notifications/ports";
import {
  deriveManualWeeklyDigestMonitoringOutcome,
  serializeManualWeeklyDigestMonitoringResponse,
} from "./notification-manual-trigger";

function buildRun(
  overrides: Partial<PersistedNotificationRun> = {}
): PersistedNotificationRun {
  return {
    id: "run-1",
    userId: "user-1",
    status: "COMPLETED",
    triggerSource: "manual",
    notificationType: "weekly_digest",
    periodKey: "2026-02-16",
    dedupeKey: "notif:user-1:weekly_digest:2026-02-16",
    meta: {},
    error: null,
    startedAt: "2026-02-22T03:00:00.000Z",
    finishedAt: "2026-02-22T03:00:01.000Z",
    createdAt: "2026-02-22T03:00:00.000Z",
    updatedAt: "2026-02-22T03:00:01.000Z",
    ...overrides,
  };
}

function buildDelivery(
  status: PersistedNotificationDelivery["status"],
  overrides: Partial<PersistedNotificationDelivery> = {}
): PersistedNotificationDelivery {
  return {
    id: `delivery-${status.toLowerCase()}`,
    notificationRunId: "run-1",
    userId: "user-1",
    channel: "WHATSAPP",
    status,
    dedupeKey: `weekly_digest:whatsapp:user-1:2026-02-16:${status}`,
    periodKey: "2026-02-16",
    destination: null,
    attemptCount: 1,
    providerMessageId: null,
    error: null,
    meta: {},
    queuedAt: null,
    sentAt: null,
    failedAt: null,
    createdAt: "2026-02-22T03:00:00.000Z",
    updatedAt: "2026-02-22T03:00:01.000Z",
    ...overrides,
  };
}

describe("notification-manual-trigger serializer", () => {
  it("derives failed when run status is FAILED", () => {
    expect(
      deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: "FAILED",
        deliveries: [buildDelivery("QUEUED")],
      })
    ).toBe("failed");
  });

  it("derives failed when any delivery is FAILED", () => {
    expect(
      deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: "COMPLETED",
        deliveries: [buildDelivery("FAILED")],
      })
    ).toBe("failed");
  });

  it("derives sent when at least one delivery is SENT and no failure exists", () => {
    expect(
      deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: "COMPLETED",
        deliveries: [buildDelivery("QUEUED"), buildDelivery("SENT")],
      })
    ).toBe("sent");
  });

  it("derives queued when at least one delivery is QUEUED and no sent or failed exists", () => {
    expect(
      deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: "COMPLETED",
        deliveries: [buildDelivery("QUEUED")],
      })
    ).toBe("queued");
  });

  it("derives blocked_or_skipped when no queued/sent/failed deliveries exist", () => {
    expect(
      deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: "COMPLETED",
        deliveries: [buildDelivery("SKIPPED")],
      })
    ).toBe("blocked_or_skipped");
  });

  it("derives blocked_or_skipped when deliveries array is empty", () => {
    expect(
      deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: "COMPLETED",
        deliveries: [],
      })
    ).toBe("blocked_or_skipped");
  });

  it("serializes monitoring response with deterministic outcomes and pagination metadata", () => {
    const response = serializeManualWeeklyDigestMonitoringResponse({
      runs: [
        {
          run: buildRun(),
          deliveries: [buildDelivery("QUEUED")],
        },
        {
          run: buildRun({
            id: "run-2",
            status: "FAILED",
            error: "runtime failed",
          }),
          deliveries: [
            buildDelivery("FAILED", {
              id: "delivery-failed",
              notificationRunId: "run-2",
              error: "provider failed",
            }),
          ],
        },
      ],
      count: 10,
      limit: 50,
      offset: 0,
    });

    expect(response).toEqual({
      success: true,
      count: 10,
      pagination: {
        limit: 50,
        offset: 0,
      },
      data: [
        expect.objectContaining({
          run: expect.objectContaining({
            id: "run-1",
            status: "COMPLETED",
          }),
          deliveries: [
            expect.objectContaining({
              id: "delivery-queued",
              status: "QUEUED",
            }),
          ],
          outcome: "queued",
        }),
        expect.objectContaining({
          run: expect.objectContaining({
            id: "run-2",
            status: "FAILED",
          }),
          deliveries: [
            expect.objectContaining({
              id: "delivery-failed",
              status: "FAILED",
            }),
          ],
          outcome: "failed",
        }),
      ],
    });
  });

  it("sanitizes run and delivery error fields in monitoring response", () => {
    const response = serializeManualWeeklyDigestMonitoringResponse({
      runs: [
        {
          run: buildRun({
            error:
              "  Runtime failed with detailed stack trace and extra spacing that should be normalized and trimmed for admin-safe response output.  ",
          }),
          deliveries: [
            buildDelivery("FAILED", {
              error:
                "  Provider failed with internal details\\nthat should not leak with line breaks in raw form.  ",
            }),
          ],
        },
      ],
      count: 1,
      limit: 20,
      offset: 0,
    });

    expect(response.data[0]?.run.error).toBe(
      "Runtime failed with detailed stack trace and extra spacing that should be normalized and trimmed for admin-safe response output."
    );
    expect(response.data[0]?.deliveries[0]?.error).toBe(
      "Provider failed with internal details that should not leak with line breaks in raw form."
    );
  });
});
