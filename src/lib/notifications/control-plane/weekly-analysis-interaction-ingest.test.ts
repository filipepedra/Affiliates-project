/** @jest-environment node */

import * as Sentry from "@sentry/nextjs";
import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { prismaNotificationInteractionReceiptRepository } from "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository";
import { ingestWeeklyAnalysisInteractionPayload } from "./weekly-analysis-interaction-ingest";

jest.mock("@sentry/nextjs", () => ({
  captureMessage: jest.fn(),
}));

jest.mock("@/inngest/client", () => ({
  inngest: {
    send: jest.fn(),
  },
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: jest.fn(),
    },
    notificationRun: {
      findFirst: jest.fn(),
    },
    notificationDelivery: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  },
}));

jest.mock(
  "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository",
  () => ({
    prismaNotificationInteractionReceiptRepository: {
      findByUserPeriodAction: jest.fn(),
      upsertPendingReceipt: jest.fn(),
    },
  })
);

const mockedInngest = inngest as unknown as {
  send: jest.Mock;
};
const mockedPrisma = prisma as unknown as {
  user: {
    findFirst: jest.Mock;
  };
  notificationRun: {
    findFirst: jest.Mock;
  };
  notificationDelivery: {
    findFirst: jest.Mock;
    update: jest.Mock;
  };
};
const mockedReceiptRepository =
  prismaNotificationInteractionReceiptRepository as unknown as {
    findByUserPeriodAction: jest.Mock;
    upsertPendingReceipt: jest.Mock;
  };
const mockedCaptureMessage = Sentry.captureMessage as jest.MockedFunction<
  typeof Sentry.captureMessage
>;

function buildQuickReplyPayload(): Record<string, unknown> {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "entry-1",
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              contacts: [{ wa_id: "5511999999999" }],
              messages: [
                {
                  id: "wamid.inbound.1",
                  from: "5511999999999",
                  timestamp: "1713146400",
                  type: "button",
                  button: {
                    payload: "open_weekly_analysis:2026-04-13",
                    text: "Ver análise",
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function buildQuickReplyPayloadWithContext(
  contextMessageId: string
): Record<string, unknown> {
  const payload = buildQuickReplyPayload() as {
    entry: Array<{
      changes: Array<{
        value: {
          messages: Array<Record<string, unknown>>;
        };
      }>;
    }>;
  };
  const message = payload.entry[0].changes[0].value.messages[0];
  message.context = { id: contextMessageId };
  return payload;
}

describe("ingestWeeklyAnalysisInteractionPayload", () => {
  const originalProcessingStaleThresholdSec =
    process.env.PROCESSING_STALE_THRESHOLD_SEC;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PROCESSING_STALE_THRESHOLD_SEC = "300";
  });

  afterAll(() => {
    process.env.PROCESSING_STALE_THRESHOLD_SEC =
      originalProcessingStaleThresholdSec;
  });

  it("returns ignored when no quick reply or status exists", async () => {
    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: { object: "whatsapp_business_account" },
      correlationId: "corr-1",
      ingestMode: "replay_local",
    });

    expect(response).toEqual({
      success: true,
      ignored: true,
      ignoreReason: "unsupported_or_missing_quick_reply",
      statusesHandled: 0,
      correlationId: "corr-1",
    });
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis quick reply ignored during extraction",
      expect.objectContaining({
        extra: expect.objectContaining({
          ingestMode: "replay_local",
        }),
      })
    );
  });

  it("enqueues event and writes replay-local metadata", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-2",
      ingestMode: "replay_local",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-2",
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        meta: expect.objectContaining({
          source: "replay_local",
          ingestMode: "replay_local",
          phoneE164: "+5511999999999",
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        ingestMode: "replay_local",
        receivedAt: "2024-04-15T02:00:00.000Z",
        phoneE164: "+5511999999999",
      }),
    });
  });

  it("resolves provider context when stored destination omits plus prefix", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-ctx",
      periodKey: "2026-04-13:manualretry:run-ctx",
      destination: "5511999999999",
      notificationRun: {
        id: "run-ctx",
        userId: "user-ctx",
        notificationType: "weekly_digest",
        periodKey: "2026-04-13:manualretry:run-ctx",
      },
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-ctx",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext("wamid.outbound.ctx"),
      correlationId: "corr-provider-context",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-provider-context",
    });
    expect(mockedPrisma.user.findFirst).not.toHaveBeenCalled();
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-ctx",
        notificationRunId: "run-ctx",
        notificationDeliveryId: "delivery-ctx",
        meta: expect.objectContaining({
          contextResolutionPath: "provider_context",
          phoneE164: "+5511999999999",
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        notificationRunId: "run-ctx",
        notificationDeliveryId: "delivery-ctx",
        contextMessageId: "wamid.outbound.ctx",
        phoneE164: "+5511999999999",
      }),
    });
  });

  it("does not let a prior canonical SENT receipt block a manual retry click", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-manual-retry",
      periodKey: "2026-04-13:manualretry:run-latest",
      destination: "+5511999999999",
      notificationRun: {
        id: "run-latest",
        userId: "user-1",
        notificationType: "weekly_digest",
        periodKey: "2026-04-13:manualretry:run-latest",
      },
    });
    mockedReceiptRepository.findByUserPeriodAction.mockImplementation(
      async ({ periodKey }: { periodKey: string }) =>
        periodKey === "2026-04-13"
          ? {
              id: "receipt-old-canonical",
              status: "SENT",
              receivedAt: "2026-04-22T00:00:00.000Z",
              updatedAt: "2026-04-22T00:01:00.000Z",
            }
          : null
    );
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-manual-retry",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext("wamid.outbound.latest"),
      correlationId: "corr-manual-retry-dedupe",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-manual-retry-dedupe",
    });
    expect(mockedReceiptRepository.findByUserPeriodAction).toHaveBeenCalledWith(
      {
        userId: "user-1",
        periodKey: "2026-04-13:manualretry:run-latest",
        actionKey: "open_weekly_analysis:2026-04-13",
      }
    );
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        notificationRunId: "run-latest",
        notificationDeliveryId: "delivery-manual-retry",
        periodKey: "2026-04-13:manualretry:run-latest",
        actionKey: "open_weekly_analysis:2026-04-13",
        meta: expect.objectContaining({
          canonicalPeriodKey: "2026-04-13",
          runtimePeriodKey: "2026-04-13:manualretry:run-latest",
          contextResolutionPath: "provider_context",
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        receiptId: "receipt-manual-retry",
        notificationRunId: "run-latest",
        notificationDeliveryId: "delivery-manual-retry",
        runtimePeriodKey: "2026-04-13:manualretry:run-latest",
      }),
    });
  });

  it("accepts provider context when stored destination mismatches inbound phone", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-ctx",
      periodKey: "2026-04-13:manualretry:run-ctx",
      destination: "+5511000000000",
      notificationRun: {
        id: "run-ctx",
        userId: "user-ctx",
        notificationType: "weekly_digest",
        periodKey: "2026-04-13:manualretry:run-ctx",
      },
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-ctx",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext("wamid.outbound.ctx"),
      correlationId: "corr-provider-mismatch",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-provider-mismatch",
    });
    expect(mockedPrisma.user.findFirst).not.toHaveBeenCalled();
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-ctx",
        notificationRunId: "run-ctx",
        notificationDeliveryId: "delivery-ctx",
        meta: expect.objectContaining({
          contextResolutionPath: "provider_context",
          providerContextPhoneMismatch: true,
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        notificationRunId: "run-ctx",
        notificationDeliveryId: "delivery-ctx",
        runtimePeriodKey: "2026-04-13:manualretry:run-ctx",
      }),
    });
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis provider context accepted with phone mismatch",
      expect.objectContaining({
        extra: expect.objectContaining({
          phoneMismatch: true,
          inboundPhoneRef: expect.any(String),
          deliveryDestinationRef: expect.any(String),
          contextMessageHandle: expect.any(String),
          notificationRunRef: expect.any(String),
          notificationDeliveryRef: expect.any(String),
        }),
      })
    );
    const acceptedProviderContextWarningCalls = mockedCaptureMessage.mock.calls
      .filter(
        ([message]) =>
          message ===
          "Weekly analysis provider context accepted with phone mismatch"
      )
      .map(([, context]) => context);
    expect(acceptedProviderContextWarningCalls).toHaveLength(1);
  });

  it("uses valid provider context even when phone fallback would not find a user", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-ctx",
      periodKey: "2026-04-13:manualretry:run-ctx",
      destination: "+5511000000000",
      notificationRun: {
        id: "run-ctx",
        userId: "user-ctx",
        notificationType: "weekly_digest",
        periodKey: "2026-04-13:manualretry:run-ctx",
      },
    });
    mockedPrisma.user.findFirst.mockResolvedValue(null);
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-ctx",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext("wamid.outbound.ctx"),
      correlationId: "corr-provider-no-phone-user",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-provider-no-phone-user",
    });
    expect(mockedPrisma.user.findFirst).not.toHaveBeenCalled();
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-ctx",
        notificationRunId: "run-ctx",
        notificationDeliveryId: "delivery-ctx",
        meta: expect.objectContaining({
          contextResolutionPath: "provider_context",
          providerContextPhoneMismatch: true,
        }),
      })
    );
  });

  it("rejects provider context that fails integrity checks and falls back by phone", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-invalid",
      periodKey: "2026-04-13:manualretry:run-invalid",
      destination: "+5511999999999",
      notificationRun: {
        id: "run-invalid",
        userId: "user-invalid",
        notificationType: "daily_digest",
        periodKey: "2026-04-13:manualretry:run-invalid",
      },
    });
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext("wamid.outbound.invalid"),
      correlationId: "corr-provider-invalid",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-provider-invalid",
    });
    expect(mockedPrisma.user.findFirst).toHaveBeenCalledWith({
      where: { phone: "+5511999999999" },
      select: { id: true },
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        notificationRunId: "run-1",
        notificationDeliveryId: "delivery-1",
        meta: expect.objectContaining({
          contextResolutionPath: "period_runtime",
        }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis provider context rejected by integrity check",
      expect.objectContaining({
        extra: expect.objectContaining({
          rejectReason: "notification_type_mismatch",
          contextMessageHandle: expect.any(String),
          notificationRunRef: expect.any(String),
          notificationDeliveryRef: expect.any(String),
        }),
      })
    );
  });

  it("rejects provider context with incompatible period key and falls back by phone", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-invalid-period",
      periodKey: "2026-04-06:manualretry:run-invalid-period",
      destination: "+5511999999999",
      notificationRun: {
        id: "run-invalid-period",
        userId: "user-invalid-period",
        notificationType: "weekly_digest",
        periodKey: "2026-04-06:manualretry:run-invalid-period",
      },
    });
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext(
        "wamid.outbound.invalid-period"
      ),
      correlationId: "corr-provider-invalid-period",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-provider-invalid-period",
    });
    expect(mockedPrisma.user.findFirst).toHaveBeenCalledWith({
      where: { phone: "+5511999999999" },
      select: { id: true },
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        notificationRunId: "run-1",
        notificationDeliveryId: "delivery-1",
        meta: expect.objectContaining({
          contextResolutionPath: "period_runtime",
        }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis provider context rejected by integrity check",
      expect.objectContaining({
        extra: expect.objectContaining({
          rejectReason: "period_key_mismatch",
          contextMessageHandle: expect.any(String),
          notificationRunRef: expect.any(String),
          notificationDeliveryRef: expect.any(String),
        }),
      })
    );
  });

  it("rejects provider context without notification run and falls back by phone", async () => {
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-missing-run",
      periodKey: "2026-04-13:manualretry:run-missing",
      destination: "+5511999999999",
      notificationRun: null,
    });
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayloadWithContext("wamid.outbound.missing-run"),
      correlationId: "corr-provider-missing-run",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-provider-missing-run",
    });
    expect(mockedPrisma.user.findFirst).toHaveBeenCalledWith({
      where: { phone: "+5511999999999" },
      select: { id: true },
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        notificationRunId: "run-1",
        notificationDeliveryId: "delivery-1",
        meta: expect.objectContaining({
          contextResolutionPath: "period_runtime",
        }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis provider context rejected by integrity check",
      expect.objectContaining({
        extra: expect.objectContaining({
          rejectReason: "missing_notification_run",
          contextMessageHandle: expect.any(String),
          notificationDeliveryRef: expect.any(String),
        }),
      })
    );
  });

  it("logs a safe diagnostic when context message id is absent", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-context-absent",
      ingestMode: "webhook_meta",
    });

    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis quick reply context message missing",
      expect.objectContaining({
        extra: expect.objectContaining({
          correlationId: "corr-context-absent",
          ingestMode: "webhook_meta",
          canonicalPeriodKey: "2026-04-13",
          contextResolutionPath: "period_runtime",
          sourceMessageHandle: expect.any(String),
        }),
      })
    );
  });

  it("logs missing-context diagnostics for the phone fallback context path", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst
      .mockResolvedValueOnce({
        id: "run-no-delivery",
        periodKey: "2026-04-13:manualretry:run-no-delivery",
        notificationDeliveries: [],
      })
      .mockResolvedValueOnce({
        id: "run-fallback",
        periodKey: "2026-04-13:manualretry:run-fallback",
        notificationDeliveries: [
          {
            id: "delivery-fallback",
            providerMessageId: "wamid.outbound.fallback",
          },
        ],
      });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-fallback",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-phone-fallback",
      ingestMode: "webhook_meta",
    });

    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationRunId: "run-fallback",
        notificationDeliveryId: "delivery-fallback",
        meta: expect.objectContaining({
          contextResolutionPath: "phone_fallback",
        }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "Weekly analysis quick reply context message missing",
      expect.objectContaining({
        extra: expect.objectContaining({
          correlationId: "corr-phone-fallback",
          contextResolutionPath: "phone_fallback",
        }),
      })
    );
  });

  it("returns duplicate ignore result for existing pending receipt", async () => {
    const nowIso = new Date().toISOString();
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
      id: "receipt-1",
      status: "PENDING",
      receivedAt: nowIso,
      updatedAt: nowIso,
    });

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-3",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      ignored: true,
      statusesHandled: 0,
      ignoreReason: "already_pending",
      correlationId: "corr-3",
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).not.toHaveBeenCalled();
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("recovers stale PENDING receipts and re-enqueues interaction", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
      id: "receipt-1",
      status: "PENDING",
      updatedAt: new Date(Date.now() - 121_000),
      receivedAt: new Date(Date.now() - 121_000),
    });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-2",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-pending-stale",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-pending-stale",
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        meta: expect.objectContaining({
          recoveredFromStalePending: true,
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalled();
  });

  it("returns ignored when user cannot be resolved", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue(null);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-user-missing",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      ignored: true,
      ignoreReason: "user_not_resolved",
      statusesHandled: 0,
      correlationId: "corr-user-missing",
    });
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("returns ignored when weekly context cannot be resolved for resolved user", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue(null);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-context-missing",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      ignored: true,
      ignoreReason: "context_not_resolved",
      statusesHandled: 0,
      correlationId: "corr-context-missing",
    });
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("recovers stale PROCESSING receipts when Date fields come from Prisma", async () => {
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [
        {
          id: "delivery-1",
          providerMessageId: "wamid.outbound.1",
        },
      ],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
      id: "receipt-1",
      status: "PROCESSING",
      processedAt: new Date(Date.now() - 301_000),
      updatedAt: new Date(Date.now() - 301_000),
      receivedAt: new Date(Date.now() - 301_000),
    });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-2",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload: buildQuickReplyPayload(),
      correlationId: "corr-4",
      ingestMode: "webhook_meta",
    });

    expect(response).toEqual({
      success: true,
      statusesHandled: 0,
      correlationId: "corr-4",
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalled();
    expect(mockedInngest.send).toHaveBeenCalled();
  });
});
