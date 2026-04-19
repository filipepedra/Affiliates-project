/** @jest-environment node */

import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import type { NotificationsEngineRunResult } from "@/lib/notifications";
import { requireAdmin } from "@/lib/admin/utils";
import { captureServerAnalyticsEvent } from "@/lib/posthog";
import { prisma } from "@/lib/prisma";
import {
  listWeeklyDigestMonitoringRuns,
  type NotificationRunWithDeliveriesForMonitoring,
} from "@/lib/notifications/adapters/prisma/notification-run-repository";
import { runWeeklyDigestManualTrigger } from "@/lib/notifications/control-plane/weekly-digest-manual-trigger";
import { GET, POST } from "./route";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
  },
}));

jest.mock(
  "@/lib/notifications/control-plane/weekly-digest-manual-trigger",
  () => ({
    runWeeklyDigestManualTrigger: jest.fn(),
  })
);

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.mock("@/lib/posthog", () => ({
  captureServerAnalyticsEvent: jest.fn(),
}));

jest.mock(
  "@/lib/notifications/adapters/prisma/notification-run-repository",
  () => ({
    listWeeklyDigestMonitoringRuns: jest.fn(),
  })
);

jest.mock("crypto", () => {
  const actual = jest.requireActual("crypto");
  return {
    ...actual,
    randomUUID: jest.fn(),
  };
});

type RuntimeResultParams = {
  periodKey?: string;
  outcome?: "skipped" | "queued" | "sent" | "failed";
  deliveryStatus?: "PENDING" | "QUEUED" | "SENT" | "FAILED" | "SKIPPED";
  reasonCodes?: string[];
  policyAllowed?: boolean | null;
  payloadLocales?: string[];
};

function buildRuntimeResult(
  params: RuntimeResultParams = {}
): NotificationsEngineRunResult {
  const periodKey = params.periodKey ?? "2026-02-16";
  const outcome = params.outcome ?? "queued";
  const deliveryStatus = params.deliveryStatus ?? "QUEUED";
  const payloadLocales = params.payloadLocales ?? ["pt-BR"];

  return {
    notificationKind: "weekly_digest",
    outcome,
    run: {
      id: "run-1",
      userId: "user-target",
      status: outcome === "failed" ? "FAILED" : "COMPLETED",
      triggerSource: "manual",
      notificationType: "weekly_digest",
      periodKey,
      dedupeKey: `notif:user-target:weekly_digest:${periodKey}`,
      meta: {},
      error: outcome === "failed" ? "Runtime failed" : null,
      startedAt: "2026-02-22T03:00:00.000Z",
      finishedAt: "2026-02-22T03:00:01.000Z",
      createdAt: "2026-02-22T03:00:00.000Z",
      updatedAt: "2026-02-22T03:00:01.000Z",
    },
    delivery: {
      id: "delivery-1",
      notificationRunId: "run-1",
      userId: "user-target",
      channel: "WHATSAPP",
      status: deliveryStatus,
      dedupeKey: `weekly_digest:whatsapp:user-target:${periodKey}`,
      periodKey,
      destination: "+5511999999999",
      attemptCount:
        deliveryStatus === "PENDING" || deliveryStatus === "SKIPPED" ? 0 : 1,
      providerMessageId:
        deliveryStatus === "QUEUED" || deliveryStatus === "SENT"
          ? "provider-message-id"
          : null,
      error: deliveryStatus === "FAILED" ? "provider error" : null,
      meta:
        params.policyAllowed === null || params.policyAllowed === undefined
          ? {}
          : {
              policyAllowed: params.policyAllowed,
            },
      queuedAt: deliveryStatus === "QUEUED" ? "2026-02-22T03:00:01.000Z" : null,
      sentAt: deliveryStatus === "SENT" ? "2026-02-22T03:00:01.000Z" : null,
      failedAt: deliveryStatus === "FAILED" ? "2026-02-22T03:00:01.000Z" : null,
      createdAt: "2026-02-22T03:00:00.000Z",
      updatedAt: "2026-02-22T03:00:01.000Z",
    },
    snapshot: null,
    candidates: [
      {
        id: "candidate-1",
        notificationKind: "weekly_digest",
        tags: ["weekly_digest", "cashflow"],
        theme: "cashflow",
        period: {
          kind: "calendar_week",
          startAt: "2026-02-16T03:00:00.000Z",
          endAt: "2026-02-23T02:59:59.999Z",
          weekDefinition: "monday_to_sunday",
        },
        score: {
          relevance: 0.8,
          confidence: 0.8,
          priority: 0.8,
          total: 0.8,
        },
        priority: 80,
        confidence: 0.8,
        reasoningSummary: "Candidate summary",
        evidence: [],
        eligible: true,
        contentBrief: {
          headlineAngle: "weekly_digest_cashflow_focus",
          keyFacts: ["fact-1"],
          suggestedHighlights: [{ text: "highlight-1" }],
        },
      },
    ],
    selectedCandidates: [
      {
        id: "candidate-1",
        notificationKind: "weekly_digest",
        tags: ["weekly_digest", "cashflow"],
        theme: "cashflow",
        period: {
          kind: "calendar_week",
          startAt: "2026-02-16T03:00:00.000Z",
          endAt: "2026-02-23T02:59:59.999Z",
          weekDefinition: "monday_to_sunday",
        },
        score: {
          relevance: 0.8,
          confidence: 0.8,
          priority: 0.8,
          total: 0.8,
        },
        priority: 80,
        confidence: 0.8,
        reasoningSummary: "Candidate summary",
        evidence: [],
        eligible: true,
        contentBrief: {
          headlineAngle: "weekly_digest_cashflow_focus",
          keyFacts: ["fact-1"],
          suggestedHighlights: [{ text: "highlight-1" }],
        },
      },
    ],
    payloads: payloadLocales.map((locale, index) => ({
      id: `payload-${index + 1}`,
      notificationKind: "weekly_digest",
      period: {
        kind: "calendar_week",
        startAt: "2026-02-16T03:00:00.000Z",
        endAt: "2026-02-23T02:59:59.999Z",
        weekDefinition: "monday_to_sunday",
      },
      content: {
        title: "Resumo semanal",
        summary: "Resumo",
        highlights: [{ text: "highlight-1" }],
        locale,
      },
      metadata: {
        priority: 80,
        candidateId: "candidate-1",
        dedupeKey: `weekly_digest:whatsapp:user-target:${periodKey}`,
        idempotencyKey: `notif:user-target:weekly_digest:${periodKey}`,
      },
    })),
    skipReasonCodes: params.reasonCodes ?? [],
  };
}

function buildRequest(body: unknown): Request {
  return new Request(
    "http://localhost/api/admin/notifications/weekly-digest/trigger",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
}

function buildGetRequest(query = ""): Request {
  const suffix = query.length > 0 ? `?${query}` : "";
  return new Request(
    `http://localhost/api/admin/notifications/weekly-digest/trigger${suffix}`,
    {
      method: "GET",
    }
  );
}

function buildMonitoringRun(
  overrides: Partial<NotificationRunWithDeliveriesForMonitoring> = {}
): NotificationRunWithDeliveriesForMonitoring {
  const baseRun: NotificationRunWithDeliveriesForMonitoring = {
    run: {
      id: "run-monitor-1",
      userId: "user-target",
      status: "COMPLETED",
      triggerSource: "manual",
      notificationType: "weekly_digest",
      periodKey: "2026-02-16",
      dedupeKey: "notif:user-target:weekly_digest:2026-02-16",
      meta: {},
      error: null,
      startedAt: "2026-02-22T03:00:00.000Z",
      finishedAt: "2026-02-22T03:00:01.000Z",
      createdAt: "2026-02-22T03:00:00.000Z",
      updatedAt: "2026-02-22T03:00:01.000Z",
    },
    deliveries: [
      {
        id: "delivery-monitor-1",
        notificationRunId: "run-monitor-1",
        userId: "user-target",
        channel: "WHATSAPP",
        status: "QUEUED",
        dedupeKey: "weekly_digest:whatsapp:user-target:2026-02-16",
        periodKey: "2026-02-16",
        destination: null,
        attemptCount: 1,
        providerMessageId: "provider-1",
        error: null,
        meta: {},
        queuedAt: "2026-02-22T03:00:01.000Z",
        sentAt: null,
        failedAt: null,
        createdAt: "2026-02-22T03:00:00.000Z",
        updatedAt: "2026-02-22T03:00:01.000Z",
      },
    ],
  };

  return {
    run: {
      ...baseRun.run,
      ...overrides.run,
    },
    deliveries: overrides.deliveries ?? baseRun.deliveries,
  };
}

function assertResponse(response: Response | undefined): Response {
  if (!response) {
    throw new Error("Expected route handler response");
  }

  return response;
}

describe("GET /api/admin/notifications/weekly-digest/trigger", () => {
  const mockRequireAdmin = requireAdmin as jest.MockedFunction<
    typeof requireAdmin
  >;
  const mockListWeeklyDigestMonitoringRuns =
    listWeeklyDigestMonitoringRuns as jest.MockedFunction<
      typeof listWeeklyDigestMonitoringRuns
    >;
  const mockCaptureException = Sentry.captureException as jest.MockedFunction<
    typeof Sentry.captureException
  >;
  const mockCaptureServerAnalyticsEvent =
    captureServerAnalyticsEvent as jest.MockedFunction<
      typeof captureServerAnalyticsEvent
    >;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({
      admin: {
        id: "admin-1",
      },
    });
    mockListWeeklyDigestMonitoringRuns.mockResolvedValue({
      count: 1,
      runs: [buildMonitoringRun()],
    });
  });

  it("returns 401 for unauthenticated users", async () => {
    mockRequireAdmin.mockResolvedValue({
      error: new NextResponse("Nao autorizado", { status: 401 }),
    });

    const response = assertResponse(await GET(buildGetRequest()));

    expect(response.status).toBe(401);
  });

  it("returns 403 for non-admin users", async () => {
    mockRequireAdmin.mockResolvedValue({
      error: new NextResponse("Forbidden", { status: 403 }),
    });

    const response = assertResponse(await GET(buildGetRequest()));

    expect(response.status).toBe(403);
  });

  it("returns 400 for invalid query params with stable error envelope", async () => {
    const response = assertResponse(await GET(buildGetRequest("limit=999")));
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: {
        code: "INVALID_REQUEST",
        message: "limit must be an integer between 1 and 200",
      },
    });
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("applies filters and pagination, returning runs with related deliveries and pagination metadata", async () => {
    mockListWeeklyDigestMonitoringRuns.mockResolvedValue({
      count: 2,
      runs: [
        buildMonitoringRun(),
        buildMonitoringRun({
          run: {
            id: "run-monitor-2",
            userId: "user-target",
            status: "FAILED",
            triggerSource: "manual",
            notificationType: "weekly_digest",
            periodKey: "2026-02-16",
            dedupeKey: "notif:user-target:weekly_digest:2026-02-16:2",
            meta: {},
            error: "runtime failed",
            startedAt: "2026-02-22T03:10:00.000Z",
            finishedAt: "2026-02-22T03:10:01.000Z",
            createdAt: "2026-02-22T03:10:00.000Z",
            updatedAt: "2026-02-22T03:10:01.000Z",
          },
          deliveries: [
            {
              id: "delivery-monitor-2",
              notificationRunId: "run-monitor-2",
              userId: "user-target",
              channel: "WHATSAPP",
              status: "FAILED",
              dedupeKey: "weekly_digest:whatsapp:user-target:2026-02-16:2",
              periodKey: "2026-02-16",
              destination: null,
              attemptCount: 1,
              providerMessageId: null,
              error: "provider failed",
              meta: {},
              queuedAt: null,
              sentAt: null,
              failedAt: "2026-02-22T03:10:01.000Z",
              createdAt: "2026-02-22T03:10:00.000Z",
              updatedAt: "2026-02-22T03:10:01.000Z",
            },
          ],
        }),
      ],
    });

    const response = assertResponse(
      await GET(
        buildGetRequest(
          "periodKey=2026-02-16&runStatus=FAILED&deliveryStatus=FAILED&outcome=failed&limit=20&offset=0"
        )
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(mockListWeeklyDigestMonitoringRuns).toHaveBeenCalledWith({
      periodKey: "2026-02-16",
      runStatuses: ["FAILED"],
      deliveryStatuses: ["FAILED"],
      outcomes: ["failed"],
      limit: 20,
      offset: 0,
    });
    expect(payload).toEqual({
      success: true,
      count: 2,
      pagination: {
        limit: 20,
        offset: 0,
      },
      data: [
        expect.objectContaining({
          run: expect.objectContaining({
            id: "run-monitor-1",
            status: "COMPLETED",
          }),
          deliveries: [
            expect.objectContaining({
              id: "delivery-monitor-1",
              status: "QUEUED",
            }),
          ],
          outcome: "queued",
        }),
        expect.objectContaining({
          run: expect.objectContaining({
            id: "run-monitor-2",
            status: "FAILED",
          }),
          deliveries: [
            expect.objectContaining({
              id: "delivery-monitor-2",
              status: "FAILED",
            }),
          ],
          outcome: "failed",
        }),
      ],
    });
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_manual_monitoring_requested",
      properties: expect.objectContaining({
        has_period_key_filter: true,
        has_run_status_filter: true,
        has_delivery_status_filter: true,
        has_outcome_filter: true,
        limit: 20,
      }),
    });
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_manual_monitoring_completed",
      properties: expect.objectContaining({
        has_period_key_filter: true,
        has_run_status_filter: true,
        has_delivery_status_filter: true,
        has_outcome_filter: true,
        limit: 20,
        result_count: 2,
      }),
    });
  });

  it("returns 500 and reports unexpected monitoring failures", async () => {
    mockListWeeklyDigestMonitoringRuns.mockRejectedValue(
      new Error("query failed")
    );

    const response = assertResponse(await GET(buildGetRequest("limit=20")));
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: {
        code: "MANUAL_MONITORING_RUNTIME_ERROR",
        message: "Internal server error",
      },
    });
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_manual_monitoring_failed",
      properties: expect.objectContaining({
        has_period_key_filter: false,
        has_run_status_filter: false,
        has_delivery_status_filter: false,
        has_outcome_filter: false,
        limit: 20,
        error_class: "Error",
      }),
    });
  });
});

describe("POST /api/admin/notifications/weekly-digest/trigger", () => {
  const mockRequireAdmin = requireAdmin as jest.MockedFunction<
    typeof requireAdmin
  >;
  const mockFindUnique = prisma.user.findUnique as jest.Mock;
  const mockRunWeeklyDigestManualTrigger =
    runWeeklyDigestManualTrigger as jest.MockedFunction<
      typeof runWeeklyDigestManualTrigger
    >;
  const mockRandomUUID = randomUUID as jest.MockedFunction<typeof randomUUID>;
  const mockCaptureException = Sentry.captureException as jest.MockedFunction<
    typeof Sentry.captureException
  >;
  const mockCaptureServerAnalyticsEvent =
    captureServerAnalyticsEvent as jest.MockedFunction<
      typeof captureServerAnalyticsEvent
    >;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({
      admin: {
        id: "admin-1",
      },
    });
    mockFindUnique.mockResolvedValue({
      id: "user-target",
    });
    mockRandomUUID.mockReturnValue("00000000-0000-0000-0000-000000000001");
    mockRunWeeklyDigestManualTrigger.mockResolvedValue(buildRuntimeResult());
  });

  it("returns 401 for unauthenticated users", async () => {
    mockRequireAdmin.mockResolvedValue({
      error: new NextResponse("Nao autorizado", { status: 401 }),
    });

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );

    expect(response.status).toBe(401);
  });

  it("returns 403 for non-admin users", async () => {
    mockRequireAdmin.mockResolvedValue({
      error: new NextResponse("Forbidden", { status: 403 }),
    });

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );

    expect(response.status).toBe(403);
  });

  it("returns 400 for invalid input", async () => {
    const response = assertResponse(
      await POST(
        buildRequest({
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("INVALID_REQUEST");
  });

  it("returns 400 for invalid JSON body", async () => {
    const response = assertResponse(
      await POST(
        new Request(
          "http://localhost/api/admin/notifications/weekly-digest/trigger",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: '{"userId":',
          }
        )
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: {
        code: "INVALID_REQUEST",
        message: "Invalid JSON body",
      },
    });
  });

  it("returns 400 when both weekRef and explicitPeriod are provided", async () => {
    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "dry_run",
          weekRef: "2026-02-16",
          explicitPeriod: {
            startAt: "2026-02-16T03:00:00.000Z",
            endAt: "2026-02-23T02:59:59.999Z",
            weekDefinition: "monday_to_sunday",
          },
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("INVALID_REQUEST");
  });

  it("accepts explicitPeriod selector and derives canonical week in Brazil timezone", async () => {
    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          explicitPeriod: {
            startAt: "2026-02-16T03:00:00.000Z",
            endAt: "2026-02-23T02:59:59.999Z",
            weekDefinition: "monday_to_sunday",
          },
        })
      )
    );
    const payload = await response.json();
    const runtimeCall = mockRunWeeklyDigestManualTrigger.mock.calls[0]?.[0];

    expect(response.status).toBe(200);
    expect(payload.request.canonicalPeriodKey).toBe("2026-02-16");
    expect(payload.request.runtimePeriodKey).toBe("2026-02-16");
    expect(payload.request.weekRef).toBeUndefined();
    expect(runtimeCall?.input.period).toMatchObject({
      kind: "calendar_week",
      weekDefinition: "monday_to_sunday",
      weekRef: "2026-02-16",
      timezone: "America/Sao_Paulo",
      startAt: "2026-02-16T00:00:00.000-03:00",
      endAt: "2026-02-22T23:59:59.999-03:00",
    });
  });

  it("normalizes sunday weekRef input to monday canonicalPeriodKey", async () => {
    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          weekRef: "2026-02-22",
        })
      )
    );
    const payload = await response.json();
    const runtimeCall = mockRunWeeklyDigestManualTrigger.mock.calls[0]?.[0];

    expect(response.status).toBe(200);
    expect(payload.request.canonicalPeriodKey).toBe("2026-02-16");
    expect(payload.request.runtimePeriodKey).toBe("2026-02-16");
    expect(payload.request.weekRef).toBe("2026-02-16");
    expect(runtimeCall?.input.idempotency.periodKey).toBe("2026-02-16");
    expect(runtimeCall?.input.period).toMatchObject({
      weekRef: "2026-02-16",
      weekDefinition: "monday_to_sunday",
      startAt: "2026-02-16T00:00:00.000-03:00",
      endAt: "2026-02-22T23:59:59.999-03:00",
    });
  });

  it("returns 400 when explicitPeriod.startAt is not Monday or Sunday in Brazil timezone", async () => {
    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          explicitPeriod: {
            startAt: "2026-02-17T03:00:00.000Z",
            endAt: "2026-02-24T02:59:59.999Z",
            weekDefinition: "monday_to_sunday",
          },
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: {
        code: "INVALID_REQUEST",
        message:
          "explicitPeriod.startAt must resolve to a Monday or Sunday in America/Sao_Paulo",
      },
    });
  });

  it("returns 400 when explicitPeriod range is invalid", async () => {
    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          explicitPeriod: {
            startAt: "2026-02-22T02:59:59.999Z",
            endAt: "2026-02-16T03:00:00.000Z",
            weekDefinition: "monday_to_sunday",
          },
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("INVALID_REQUEST");
  });

  it("returns 404 when target user does not exist", async () => {
    mockFindUnique.mockResolvedValue(null);

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "missing-user",
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error.code).toBe("TARGET_USER_NOT_FOUND");
  });

  it("returns structured blocked or skipped status for blocked dry run", async () => {
    mockRunWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        deliveryStatus: "SKIPPED",
        reasonCodes: ["DRY_RUN", "WHATSAPP_OPT_IN_REQUIRED"],
        policyAllowed: false,
      })
    );

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.runtimeOutcome).toBe("skipped");
    expect(payload.operationalStatus).toEqual({
      allowed: false,
      blocked: true,
      skipped: true,
      queued: false,
      sent: false,
      failed: false,
    });
    expect(payload.reasonCodes).toEqual([
      "DRY_RUN",
      "WHATSAPP_OPT_IN_REQUIRED",
    ]);
  });

  it("returns dry run success with sanitized preview", async () => {
    mockRunWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        deliveryStatus: "SKIPPED",
        reasonCodes: ["DRY_RUN"],
        policyAllowed: true,
      })
    );

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.operationalStatus.allowed).toBe(true);
    expect(payload.operationalStatus.skipped).toBe(true);
    expect(payload.preview).toEqual(
      expect.objectContaining({
        sanitized: true,
        candidateCount: 1,
        selectedCandidateCount: 1,
        payloadCount: 1,
        locales: ["pt-BR"],
        notificationKind: "weekly_digest",
      })
    );
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_manual_trigger_requested",
      properties: {
        canonical_period_key: "2026-02-16",
        mode: "dry_run",
      },
    });
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_manual_trigger_completed",
      properties: {
        canonical_period_key: "2026-02-16",
        mode: "dry_run",
        outcome: "skipped",
        public_status: "blocked_or_skipped",
      },
    });
  });

  it("returns explicit no-transactions analysis summary for skipped manual analysis", async () => {
    mockRunWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        deliveryStatus: "SKIPPED",
        reasonCodes: ["no_weekly_transactions_in_period"],
        policyAllowed: true,
      })
    );

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.runtimeOutcome).toBe("skipped");
    expect(payload.reasonCodes).toEqual(["no_weekly_transactions_in_period"]);
    expect(payload.analysisSummary).toEqual({
      code: "NO_WEEKLY_TRANSACTIONS",
      message:
        "Não identificamos movimentações de entrada ou saída nas suas contas no período selecionado.",
    });
  });

  it("returns structured queued status for live queued outcome", async () => {
    mockRunWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "queued",
        deliveryStatus: "QUEUED",
      })
    );

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.runtimeOutcome).toBe("queued");
    expect(payload.operationalStatus.queued).toBe(true);
    expect(payload.operationalStatus.failed).toBe(false);
  });

  it("returns structured sent status for live sent outcome", async () => {
    mockRunWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "sent",
        deliveryStatus: "SENT",
      })
    );

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.runtimeOutcome).toBe("sent");
    expect(payload.operationalStatus.sent).toBe(true);
    expect(payload.operationalStatus.failed).toBe(false);
  });

  it("returns 500 with sanitized error when runtime fails", async () => {
    mockRunWeeklyDigestManualTrigger.mockRejectedValue(
      new Error("runtime exploded")
    );

    const response = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          weekRef: "2026-02-16",
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: {
        code: "MANUAL_TRIGGER_RUNTIME_ERROR",
        message: "Internal server error",
      },
    });
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_manual_trigger_failed",
      properties: {
        canonical_period_key: "2026-02-16",
        error_class: "Error",
        mode: "live",
        stage: "manual_trigger",
      },
    });
  });

  it("dedupe_alternative_b_separates_dry_run_from_live_period_keys", async () => {
    mockRandomUUID
      .mockReturnValueOnce("00000000-0000-0000-0000-000000000111")
      .mockReturnValueOnce("00000000-0000-0000-0000-000000000222");
    mockRunWeeklyDigestManualTrigger.mockImplementation(async ({ input }) =>
      buildRuntimeResult({
        periodKey: input.idempotency.periodKey,
        outcome: input.dryRun ? "skipped" : "queued",
        deliveryStatus: input.dryRun ? "SKIPPED" : "QUEUED",
        reasonCodes: input.dryRun ? ["DRY_RUN"] : [],
        policyAllowed: input.dryRun ? true : null,
      })
    );

    const dryRunResponse = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "dry_run",
          weekRef: "2026-02-16",
        })
      )
    );
    const liveResponse = assertResponse(
      await POST(
        buildRequest({
          userId: "user-target",
          mode: "live",
          weekRef: "2026-02-16",
        })
      )
    );

    const dryRunPayload = await dryRunResponse.json();
    const livePayload = await liveResponse.json();
    const dryRunCall = mockRunWeeklyDigestManualTrigger.mock.calls[0]?.[0];
    const liveCall = mockRunWeeklyDigestManualTrigger.mock.calls[1]?.[0];

    expect(dryRunCall?.input.idempotency.periodKey).toBe(
      "2026-02-16:dryrun:00000000-0000-0000-0000-000000000111"
    );
    expect(liveCall?.input.idempotency.periodKey).toBe("2026-02-16");
    expect(dryRunPayload.request.canonicalPeriodKey).toBe("2026-02-16");
    expect(livePayload.request.canonicalPeriodKey).toBe("2026-02-16");
    expect(dryRunPayload.request.runtimePeriodKey).toBe(
      "2026-02-16:dryrun:00000000-0000-0000-0000-000000000111"
    );
    expect(livePayload.request.runtimePeriodKey).toBe("2026-02-16");
  });
});
