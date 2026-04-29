/** @jest-environment node */

import * as notifications from "@/lib/notifications";
import * as weeklyAnalysisFlow from "./weekly-analysis-flow";
import { prisma } from "@/lib/prisma";
import {
  evaluateManualWeeklyAnalysisPolicy,
  resolveLatestWeeklyAnalysisSelection,
  runWeeklyAnalysisManualTestForUser,
} from "./weekly-analysis-manual-trigger";

const mockCaptureException = jest.fn();

jest.mock("@sentry/nextjs", () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    unifiedTransactions: {
      count: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    notificationRun: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  },
}));

jest.mock("@/lib/notifications/adapters/clerk/clerk-phone-source", () => ({
  clerkPhoneSource: {
    getPhoneCandidates: jest.fn(async () => ({
      status: "resolved",
      candidates: [{ rawPhone: "+5511999999999", source: "primary" }],
    })),
  },
}));

const mockedPrisma = prisma as unknown as {
  unifiedTransactions: {
    count: jest.Mock;
  };
  user: {
    findUnique: jest.Mock;
    updateMany: jest.Mock;
  };
  notificationRun: {
    findUnique: jest.Mock;
    update: jest.Mock;
  };
};

describe("weekly analysis manual trigger helpers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCaptureException.mockReset();
  });

  it("selects the latest complete week that has movement", async () => {
    mockedPrisma.unifiedTransactions.count.mockImplementation(
      async ({ where }: { where: { transactionDate: { gte: Date } } }) => {
        const periodStart = where.transactionDate.gte.toISOString();
        return periodStart.startsWith("2026-04-13") ? 3 : 0;
      }
    );

    const selection = await resolveLatestWeeklyAnalysisSelection({
      userId: "user-1",
      now: new Date("2026-04-22T12:00:00.000Z"),
      lookbackWeeks: 4,
    });

    expect(selection.hasMovement).toBe(true);
    expect(selection.periodKey).toBe("2026-04-13");
  });

  it("falls back to the last complete week when there is no movement", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(0);

    const selection = await resolveLatestWeeklyAnalysisSelection({
      userId: "user-1",
      now: new Date("2026-04-22T12:00:00.000Z"),
      lookbackWeeks: 2,
    });

    expect(selection.hasMovement).toBe(false);
    expect(selection.periodKey).toBe("2026-04-13");
  });

  it("uses runtimePeriodKey in manual idempotency for live retries", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockResolvedValue({
        notificationKind: "weekly_digest",
        outcome: "queued",
        run: {
          id: "run-1",
          userId: "user-1",
          status: "COMPLETED",
          triggerSource: "manual",
          notificationType: "weekly_digest",
          periodKey: "2026-04-13:manualretry:run-manual-1",
          dedupeKey:
            "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
          meta: {},
          error: null,
          startedAt: "2026-04-13T03:00:00.000Z",
          finishedAt: "2026-04-13T03:00:01.000Z",
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        delivery: null,
        snapshot: null,
        candidates: [],
        selectedCandidates: [],
        payloads: [],
        skipReasonCodes: [],
      });

    await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(runWeeklyDigestForUserSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotency: expect.objectContaining({
          runId: "run-manual-1",
          idempotencyKey: expect.stringContaining(":manualretry:run-manual-1"),
          periodKey: expect.stringContaining(":manualretry:run-manual-1"),
        }),
      }),
      expect.any(Object)
    );

    runWeeklyDigestForUserSpy.mockRestore();
  });

  it("persists a Clerk-resolved phone after a successful manual send", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-user-1",
      phone: null,
      phoneSource: null,
      whatsappOptIn: true,
    });
    mockedPrisma.user.updateMany.mockResolvedValue({ count: 1 });
    mockedPrisma.notificationRun.findUnique.mockResolvedValue({ meta: {} });
    mockedPrisma.notificationRun.update.mockResolvedValue({});

    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockImplementation(async (input, deps) => {
        const phoneResolution = await deps.resolvePhone?.({
          userId: input.userId,
        });

        expect(phoneResolution).toEqual(
          expect.objectContaining({
            source: "clerk",
            phoneE164: "+5511999999999",
          })
        );

        return {
          notificationKind: "weekly_digest",
          outcome: "queued",
          run: {
            id: "run-1",
            userId: "user-1",
            status: "COMPLETED",
            triggerSource: "manual",
            notificationType: "weekly_digest",
            periodKey: "2026-04-13:manualretry:run-manual-1",
            dedupeKey:
              "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
            meta: {},
            error: null,
            startedAt: "2026-04-13T03:00:00.000Z",
            finishedAt: "2026-04-13T03:00:01.000Z",
            createdAt: "2026-04-13T03:00:00.000Z",
            updatedAt: "2026-04-13T03:00:01.000Z",
          },
          delivery: null,
          snapshot: buildSnapshotAvailable(),
          candidates: [],
          selectedCandidates: [],
          payloads: [],
          skipReasonCodes: [],
        };
      });
    const buildPayloadsSpy = jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisPayloadsForPeriod")
      .mockResolvedValue({
        generationMode: "ai",
        payloads: [
          {
            id: "payload-1",
            notificationKind: "weekly_digest",
            content: {
              title: "Resumo",
              summary: "Resumo da semana",
              highlights: ["Destaque"],
              tip: "Dica",
            },
            metadata: {},
          } as never,
        ],
      });
    jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisFollowupText")
      .mockReturnValue("Análise pré-gerada.");

    await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(mockedPrisma.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: "user-1",
        phone: null,
      },
      data: {
        phone: "+5511999999999",
        phoneSource: "CLERK",
      },
    });

    runWeeklyDigestForUserSpy.mockRestore();
    buildPayloadsSpy.mockRestore();
  });

  it("pre-generates and saves manual follow-up text after a successful manual send", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-user-1",
      phone: "+5511999999999",
      phoneSource: "USER_INPUT",
      whatsappOptIn: true,
    });
    mockedPrisma.notificationRun.update.mockResolvedValue({});
    mockedPrisma.notificationRun.findUnique.mockResolvedValue({
      meta: { fresh: true },
    });

    const snapshot = buildSnapshotAvailable();
    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockResolvedValue({
        notificationKind: "weekly_digest",
        outcome: "sent",
        run: {
          id: "run-1",
          userId: "user-1",
          status: "COMPLETED",
          triggerSource: "manual",
          notificationType: "weekly_digest",
          periodKey: "2026-04-13:manualretry:run-manual-1",
          dedupeKey:
            "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
          meta: { existing: true },
          error: null,
          startedAt: "2026-04-13T03:00:00.000Z",
          finishedAt: "2026-04-13T03:00:01.000Z",
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        delivery: null,
        snapshot,
        candidates: [],
        selectedCandidates: [],
        payloads: [],
        skipReasonCodes: [],
      });
    const buildPayloadsSpy = jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisPayloadsForPeriod")
      .mockResolvedValue({
        generationMode: "ai",
        payloads: [
          {
            id: "payload-1",
            notificationKind: "weekly_digest",
            content: {
              title: "Resumo",
              summary: "Resumo da semana",
              highlights: ["Destaque"],
              tip: "Dica",
            },
            metadata: {},
          } as never,
        ],
      });
    const followupTextSpy = jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisFollowupText")
      .mockReturnValue("Análise pré-gerada da semana.");

    await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(buildPayloadsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        snapshot,
        hasMovement: true,
        actionKey: expect.stringMatching(
          /^open_weekly_analysis:\d{4}-\d{2}-\d{2}$/
        ),
      })
    );
    expect(mockedPrisma.notificationRun.update).toHaveBeenCalledWith({
      where: { id: "run-1" },
      data: {
        meta: expect.objectContaining({
          fresh: true,
          preGeneratedFollowupText: "Análise pré-gerada da semana.",
          preGeneratedFollowupGenerationMode: "ai",
          preGeneratedAt: expect.any(String),
        }),
      },
    });

    runWeeklyDigestForUserSpy.mockRestore();
    buildPayloadsSpy.mockRestore();
    followupTextSpy.mockRestore();
  });

  it("does not fail the manual send when follow-up pre-generation throws", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-user-1",
      phone: "+5511999999999",
      phoneSource: "USER_INPUT",
      whatsappOptIn: true,
    });

    const runtimeResult = {
      notificationKind: "weekly_digest" as const,
      outcome: "queued" as const,
      run: {
        id: "run-1",
        userId: "user-1",
        status: "COMPLETED" as const,
        triggerSource: "manual",
        notificationType: "weekly_digest",
        periodKey: "2026-04-13:manualretry:run-manual-1",
        dedupeKey:
          "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
        meta: {},
        error: null,
        startedAt: "2026-04-13T03:00:00.000Z",
        finishedAt: "2026-04-13T03:00:01.000Z",
        createdAt: "2026-04-13T03:00:00.000Z",
        updatedAt: "2026-04-13T03:00:01.000Z",
      },
      delivery: null,
      snapshot: buildSnapshotAvailable(),
      candidates: [],
      selectedCandidates: [],
      payloads: [],
      skipReasonCodes: [],
    };
    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockResolvedValue(runtimeResult);
    const buildPayloadsSpy = jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisPayloadsForPeriod")
      .mockRejectedValue(new Error("pre-generation failed"));

    const result = await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(result.runtime).toBe(runtimeResult);
    expect(mockedPrisma.notificationRun.update).not.toHaveBeenCalled();
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "manual_followup_pre_generation",
        }),
      })
    );

    runWeeklyDigestForUserSpy.mockRestore();
    buildPayloadsSpy.mockRestore();
  });

  it("skips Clerk phone persistence log when the conditional update matches no rows", async () => {
    const consoleInfoSpy = jest.spyOn(console, "info").mockImplementation();
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-user-1",
      phone: null,
      phoneSource: null,
      whatsappOptIn: true,
    });
    mockedPrisma.user.updateMany.mockResolvedValue({ count: 0 });
    mockedPrisma.notificationRun.findUnique.mockResolvedValue({ meta: {} });
    mockedPrisma.notificationRun.update.mockResolvedValue({});

    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockImplementation(async (input, deps) => {
        await deps.resolvePhone?.({ userId: input.userId });
        return {
          notificationKind: "weekly_digest",
          outcome: "queued",
          run: {
            id: "run-1",
            userId: "user-1",
            status: "COMPLETED",
            triggerSource: "manual",
            notificationType: "weekly_digest",
            periodKey: "2026-04-13:manualretry:run-manual-1",
            dedupeKey:
              "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
            meta: {},
            error: null,
            startedAt: "2026-04-13T03:00:00.000Z",
            finishedAt: "2026-04-13T03:00:01.000Z",
            createdAt: "2026-04-13T03:00:00.000Z",
            updatedAt: "2026-04-13T03:00:01.000Z",
          },
          delivery: null,
          snapshot: buildSnapshotAvailable(),
          candidates: [],
          selectedCandidates: [],
          payloads: [],
          skipReasonCodes: [],
        };
      });
    const buildPayloadsSpy = jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisPayloadsForPeriod")
      .mockResolvedValue({
        generationMode: "ai",
        payloads: [
          {
            id: "payload-1",
            notificationKind: "weekly_digest",
            content: {
              title: "Resumo",
              summary: "Resumo da semana",
              highlights: ["Destaque"],
              tip: "Dica",
            },
            metadata: {},
          } as never,
        ],
      });
    const followupTextSpy = jest
      .spyOn(weeklyAnalysisFlow, "buildWeeklyAnalysisFollowupText")
      .mockReturnValue("Análise pré-gerada.");

    await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(mockedPrisma.user.updateMany).toHaveBeenCalled();
    expect(consoleInfoSpy).not.toHaveBeenCalledWith(
      "weekly_analysis_manual_clerk_phone_persisted",
      expect.any(Object)
    );

    runWeeklyDigestForUserSpy.mockRestore();
    buildPayloadsSpy.mockRestore();
    followupTextSpy.mockRestore();
    consoleInfoSpy.mockRestore();
  });

  it("does not persist phone or pre-generate follow-up for skipped manual outcomes", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockResolvedValue({
        notificationKind: "weekly_digest",
        outcome: "skipped",
        run: {
          id: "run-1",
          userId: "user-1",
          status: "COMPLETED",
          triggerSource: "manual",
          notificationType: "weekly_digest",
          periodKey: "2026-04-13:manualretry:run-manual-1",
          dedupeKey:
            "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
          meta: {},
          error: null,
          startedAt: "2026-04-13T03:00:00.000Z",
          finishedAt: "2026-04-13T03:00:01.000Z",
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        delivery: null,
        snapshot: buildSnapshotAvailable(),
        candidates: [],
        selectedCandidates: [],
        payloads: [],
        skipReasonCodes: ["PHONE_UNRESOLVED"],
      });
    const buildPayloadsSpy = jest.spyOn(
      weeklyAnalysisFlow,
      "buildWeeklyAnalysisPayloadsForPeriod"
    );

    await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(mockedPrisma.user.updateMany).not.toHaveBeenCalled();
    expect(mockedPrisma.notificationRun.update).not.toHaveBeenCalled();
    expect(buildPayloadsSpy).not.toHaveBeenCalled();

    runWeeklyDigestForUserSpy.mockRestore();
    buildPayloadsSpy.mockRestore();
  });
});

function buildSnapshotAvailable() {
  return {
    income: { status: "available" as const, summaryMetrics: [] },
    expenses: { status: "available" as const, summaryMetrics: [] },
  } as unknown as Parameters<
    typeof evaluateManualWeeklyAnalysisPolicy
  >[0]["snapshot"];
}

function buildSnapshotUnavailable() {
  return {
    income: { status: "unavailable" as const },
    expenses: { status: "unavailable" as const },
  } as unknown as Parameters<
    typeof evaluateManualWeeklyAnalysisPolicy
  >[0]["snapshot"];
}

function buildRunInput() {
  return {
    userId: "user-1",
    idempotency: { periodKey: "2026-04-13:manualretry:run-1" },
    period: { startAt: "2026-04-13T00:00:00Z", endAt: "2026-04-19T23:59:59Z" },
  } as Parameters<typeof evaluateManualWeeklyAnalysisPolicy>[0]["runInput"];
}

describe("evaluateManualWeeklyAnalysisPolicy", () => {
  it("allows when phone is resolved and user is opted in", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotAvailable(),
      phoneResolution: {
        status: "resolved",
        source: "user_input",
        consentState: "opted_in",
        phoneE164: "+5511999999999",
        reasons: [],
      },
    });
    expect(result.allowed).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("allows even when snapshot data is unavailable (bypasses SNAPSHOT_DATA_INSUFFICIENT)", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotUnavailable(),
      phoneResolution: {
        status: "resolved",
        source: "user_input",
        consentState: "opted_in",
        phoneE164: "+5511999999999",
        reasons: [],
      },
    });
    expect(result.allowed).toBe(true);
    expect(result.reasons).not.toContain("SNAPSHOT_DATA_INSUFFICIENT");
  });

  it("reports real snapshotSufficient=false in facts when data is unavailable", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotUnavailable(),
      phoneResolution: {
        status: "resolved",
        source: "user_input",
        consentState: "opted_in",
        phoneE164: "+5511999999999",
        reasons: [],
      },
    });
    expect(result.facts.snapshotSufficient).toBe(false);
  });

  it("blocks when phone is unresolved", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotAvailable(),
      phoneResolution: {
        status: "unresolved",
        source: "none",
        consentState: "unknown",
        phoneE164: null,
        reasons: [],
      },
    });
    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("PHONE_UNRESOLVED");
  });

  it("blocks when phone is invalid", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotAvailable(),
      phoneResolution: {
        status: "invalid",
        source: "user_input",
        consentState: "opted_in",
        phoneE164: null,
        reasons: [],
      },
    });
    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("PHONE_INVALID");
  });

  it("blocks when user has opted out of WhatsApp", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotAvailable(),
      phoneResolution: {
        status: "resolved",
        source: "user_input",
        consentState: "opted_out",
        phoneE164: "+5511999999999",
        reasons: [],
      },
    });
    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("WHATSAPP_OPT_IN_REQUIRED");
  });

  it("accumulates multiple block reasons", () => {
    const result = evaluateManualWeeklyAnalysisPolicy({
      runInput: buildRunInput(),
      snapshot: buildSnapshotUnavailable(),
      phoneResolution: {
        status: "unresolved",
        source: "none",
        consentState: "opted_out",
        phoneE164: null,
        reasons: [],
      },
    });
    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("PHONE_UNRESOLVED");
    expect(result.reasons).toContain("WHATSAPP_OPT_IN_REQUIRED");
  });
});
