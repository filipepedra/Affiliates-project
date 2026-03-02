import type { NotificationRunInput, NotificationSnapshot } from "../contracts";
import type { ResolveUserPhoneOutput } from "../phone-resolver";
import type {
  NotificationPolicyHistoryPort,
  WeeklyDigestWhatsAppHistory,
} from "../ports";
import { evaluateWhatsAppWeeklyDigestPolicy } from "./evaluate-whatsapp-weekly-digest-policy";

function createRunInput(
  overrides?: Partial<NotificationRunInput>
): NotificationRunInput {
  return {
    userId: "user-123",
    trigger: "scheduled",
    dryRun: false,
    maxNotifications: 1,
    period: {
      kind: "calendar_week",
      startAt: "2026-02-15T03:00:00.000Z",
      endAt: "2026-02-22T02:59:59.999Z",
    },
    idempotency: {
      runId: "run-123",
      idempotencyKey: "notif:user-123:weekly_digest:2026-W08",
      periodKey: "2026-W08",
    },
    ...overrides,
  };
}

function createSnapshot(
  overrides?: Partial<NotificationSnapshot>
): NotificationSnapshot {
  return {
    userId: "user-123",
    period: createRunInput().period,
    generatedAt: "2026-02-22T03:05:00.000Z",
    schemaVersion: "1",
    income: {
      status: "available",
      summaryMetrics: [],
    },
    expenses: {
      status: "available",
      summaryMetrics: [],
    },
    ...overrides,
  };
}

function createPhoneResolution(
  overrides?: Partial<ResolveUserPhoneOutput>
): ResolveUserPhoneOutput {
  return {
    phoneE164: "+5511999999999",
    source: "user_input",
    status: "resolved",
    reasons: ["PHONE_RESOLVED_FROM_USER_INPUT", "WHATSAPP_OPT_IN_PRESENT"],
    consentState: "opted_in",
    ...overrides,
  };
}

function createHistoryResult(
  overrides?: Partial<WeeklyDigestWhatsAppHistory>
): WeeklyDigestWhatsAppHistory {
  return {
    exactPeriodDeliveryExists: false,
    exactPeriodDeliveryId: null,
    exactPeriodRunId: null,
    recentEquivalentDeliveryExists: false,
    recentEquivalentDeliveryId: null,
    ...overrides,
  };
}

function createHistoryPort(result?: WeeklyDigestWhatsAppHistory): {
  history: NotificationPolicyHistoryPort;
  findWeeklyDigestWhatsAppHistory: jest.Mock;
} {
  const findWeeklyDigestWhatsAppHistory = jest
    .fn()
    .mockResolvedValue(result ?? createHistoryResult());

  return {
    history: { findWeeklyDigestWhatsAppHistory },
    findWeeklyDigestWhatsAppHistory,
  };
}

describe("evaluate-whatsapp-weekly-digest-policy", () => {
  it("allows when prerequisites pass and no blocking history exists", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(result).toEqual({
      allowed: true,
      notificationKind: "weekly_digest",
      channel: "WHATSAPP",
      reasons: [],
      facts: {
        phoneStatus: "resolved",
        phoneSource: "user_input",
        consentState: "opted_in",
        snapshotSufficient: true,
        periodKey: "2026-W08",
      },
      matchedHistory: {
        exactPeriodDeliveryId: null,
        recentEquivalentDeliveryId: null,
      },
    });
    expect(historyPort.findWeeklyDigestWhatsAppHistory).toHaveBeenCalledWith({
      userId: "user-123",
      periodKey: "2026-W08",
      periodStartAt: "2026-02-15T03:00:00.000Z",
      periodEndAt: "2026-02-22T02:59:59.999Z",
    });
  });

  it("blocks with PHONE_UNRESOLVED when the phone is unresolved", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution({
          phoneE164: null,
          source: "none",
          status: "unresolved",
        }),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["PHONE_UNRESOLVED"]);
  });

  it("blocks with PHONE_INVALID when the phone is invalid", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution({
          phoneE164: null,
          source: "none",
          status: "invalid",
        }),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["PHONE_INVALID"]);
  });

  it("blocks with WHATSAPP_OPT_IN_REQUIRED when consent is opted out", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution({ consentState: "opted_out" }),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["WHATSAPP_OPT_IN_REQUIRED"]);
  });

  it("blocks with WHATSAPP_OPT_IN_REQUIRED when consent is unknown", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution({ consentState: "unknown" }),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["WHATSAPP_OPT_IN_REQUIRED"]);
  });

  it("blocks with SNAPSHOT_DATA_INSUFFICIENT when income is unavailable", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot({
          income: { status: "unavailable", summaryMetrics: [] },
        }),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["SNAPSHOT_DATA_INSUFFICIENT"]);
  });

  it("blocks with SNAPSHOT_DATA_INSUFFICIENT when expenses are unavailable", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot({
          expenses: { status: "unavailable", summaryMetrics: [] },
        }),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["SNAPSHOT_DATA_INSUFFICIENT"]);
  });

  it("blocks with DELIVERY_ALREADY_EXISTS_FOR_PERIOD when exact-period history exists", async () => {
    const historyPort = createHistoryPort(
      createHistoryResult({
        exactPeriodDeliveryExists: true,
        exactPeriodDeliveryId: "delivery-exact",
        exactPeriodRunId: "run-exact",
      })
    );
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(["DELIVERY_ALREADY_EXISTS_FOR_PERIOD"]);
    expect(result.matchedHistory).toEqual({
      exactPeriodDeliveryId: "delivery-exact",
      recentEquivalentDeliveryId: null,
    });
  });

  it("blocks with EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW when same-window history exists", async () => {
    const historyPort = createHistoryPort(
      createHistoryResult({
        recentEquivalentDeliveryExists: true,
        recentEquivalentDeliveryId: "delivery-window",
      })
    );
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual([
      "EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW",
    ]);
    expect(result.matchedHistory).toEqual({
      exactPeriodDeliveryId: null,
      recentEquivalentDeliveryId: "delivery-window",
    });
  });

  it("accumulates multiple non-history reasons in a single result", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot({
          income: { status: "unavailable", summaryMetrics: [] },
        }),
        phoneResolution: createPhoneResolution({
          phoneE164: null,
          source: "none",
          status: "unresolved",
          consentState: "opted_out",
        }),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual([
      "PHONE_UNRESOLVED",
      "WHATSAPP_OPT_IN_REQUIRED",
      "SNAPSHOT_DATA_INSUFFICIENT",
    ]);
  });

  it("does not call the history port when a prerequisite already failed", async () => {
    const historyPort = createHistoryPort();
    const result = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput(),
        snapshot: createSnapshot({
          income: { status: "unavailable", summaryMetrics: [] },
        }),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(result.allowed).toBe(false);
    expect(result.matchedHistory).toBeUndefined();
    expect(historyPort.findWeeklyDigestWhatsAppHistory).not.toHaveBeenCalled();
  });

  it("applies the same policy behavior for dry runs and live runs", async () => {
    const historyPort = createHistoryPort(
      createHistoryResult({
        recentEquivalentDeliveryExists: true,
        recentEquivalentDeliveryId: "delivery-window",
      })
    );
    const liveResult = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput({ dryRun: false }),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );
    const dryRunResult = await evaluateWhatsAppWeeklyDigestPolicy(
      {
        notificationKind: "weekly_digest",
        runInput: createRunInput({ dryRun: true }),
        snapshot: createSnapshot(),
        phoneResolution: createPhoneResolution(),
      },
      { history: historyPort.history }
    );

    expect(dryRunResult).toEqual(liveResult);
    expect(historyPort.findWeeklyDigestWhatsAppHistory).toHaveBeenCalledTimes(2);
  });
});
