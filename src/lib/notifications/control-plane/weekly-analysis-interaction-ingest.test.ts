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
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        ingestMode: "replay_local",
        receivedAt: "2024-04-15T02:00:00.000Z",
      }),
    });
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
