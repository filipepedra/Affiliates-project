/** @jest-environment node */

const mockClaimPendingReceipt = jest.fn();
const mockMarkSent = jest.fn();
const mockMarkFailed = jest.fn();
const mockFindByUserPeriodAction = jest.fn();
const mockCreatePendingReceipt = jest.fn();
const mockUpsertPendingReceipt = jest.fn();
const mockSendMetaCloudTextMessage = jest.fn();
const mockCountWeeklyTransactions = jest.fn();
const mockBuildWeeklyAnalysisPayloadsForPeriod = jest.fn();
const mockBuildWeeklySnapshot = jest.fn();
const mockCaptureException = jest.fn();
const mockCaptureMessage = jest.fn();

jest.mock("../client", () => ({
  inngest: {
    createFunction: jest.fn(
      (
        _config: unknown,
        _event: unknown,
        handler: (input: unknown) => Promise<unknown>
      ) => handler
    ),
  },
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    notificationRun: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    notificationDelivery: {
      findUnique: jest.fn(),
    },
    notificationInteractionReceipt: {
      findUnique: jest.fn(),
    },
  },
}));

jest.mock(
  "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository",
  () => ({
    prismaNotificationInteractionReceiptRepository: {
      findByUserPeriodAction: (...args: unknown[]) =>
        mockFindByUserPeriodAction(...args),
      createPendingReceipt: (...args: unknown[]) =>
        mockCreatePendingReceipt(...args),
      upsertPendingReceipt: (...args: unknown[]) =>
        mockUpsertPendingReceipt(...args),
      claimPendingReceipt: (...args: unknown[]) =>
        mockClaimPendingReceipt(...args),
      markSent: (...args: unknown[]) => mockMarkSent(...args),
      markFailed: (...args: unknown[]) => mockMarkFailed(...args),
    },
  })
);

jest.mock("@/lib/notifications/control-plane/weekly-analysis-flow", () => ({
  parseWeeklyAnalysisQuickReplyActionKey: jest.fn((actionKey: string) => {
    const [, periodKey] = actionKey.split(":");
    return periodKey ? { periodKey } : null;
  }),
  countWeeklyTransactions: (...args: unknown[]) =>
    mockCountWeeklyTransactions(...args),
  buildWeeklyAnalysisPayloadsForPeriod: (...args: unknown[]) =>
    mockBuildWeeklyAnalysisPayloadsForPeriod(...args),
  buildWeeklyAnalysisFollowupText: jest.fn(() => "Follow-up message"),
}));

jest.mock("@/lib/notifications/weekly-snapshot", () => ({
  getWeeklyPeriodFromWeekRef: jest.fn((periodKey: string) => ({
    weekRef: periodKey,
  })),
  buildWeeklySnapshot: (...args: unknown[]) => mockBuildWeeklySnapshot(...args),
}));

jest.mock(
  "@/lib/notifications/delivery/whatsapp/meta-cloud-text-sender",
  () => ({
    sendMetaCloudTextMessage: (...args: unknown[]) =>
      mockSendMetaCloudTextMessage(...args),
  })
);

import { prisma } from "@/lib/prisma";
import { whatsappWeeklyAnalysisInteraction } from "./whatsapp-interaction";

const mockedPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  notificationRun: { findFirst: jest.Mock; findUnique: jest.Mock };
  notificationDelivery: { findUnique: jest.Mock };
  notificationInteractionReceipt: { findUnique: jest.Mock };
};

const handler = whatsappWeeklyAnalysisInteraction as unknown as (input: {
  event: {
    data: {
      sourceMessageId: string;
      replyMessageId?: string | null;
      phoneE164: string;
      actionKey: string;
      receivedAt: string;
      receiptId?: string;
    };
  };
  step: {
    run: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
  };
}) => Promise<unknown>;

function buildStepRunner() {
  return {
    run: async <T>(_name: string, fn: () => Promise<T>) => fn(),
  };
}

describe("whatsapp weekly interaction worker", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCaptureException.mockReset();
    mockCaptureMessage.mockReset();

    mockClaimPendingReceipt.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PROCESSING",
      meta: {},
    });
    mockedPrisma.notificationRun.findUnique.mockResolvedValue(null);
    mockCountWeeklyTransactions.mockResolvedValue(1);
    mockBuildWeeklySnapshot.mockResolvedValue({});
    mockBuildWeeklyAnalysisPayloadsForPeriod.mockResolvedValue({
      generationMode: "template",
      fallbackReason: null,
      payloads: [
        {
          content: {
            summary: "Resumo",
            highlights: ["Destaque"],
            tip: "Dica",
          },
          metadata: {},
        },
      ],
    });
    mockSendMetaCloudTextMessage.mockResolvedValue({
      providerMessageId: "wamid.followup.1",
    });
    mockMarkSent.mockResolvedValue({ id: "receipt-1", status: "SENT" });
  });

  it("sends follow-up from receipt-linked context even when phone lookup path is unavailable", async () => {
    mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PENDING",
      error: null,
      meta: { phoneE164: "+5511999999999" },
      receivedAt: new Date("2026-04-13T12:00:00.000Z"),
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: new Date("2026-04-13T12:00:00.000Z"),
      updatedAt: new Date("2026-04-13T12:00:00.000Z"),
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      phone: null,
    });
    mockedPrisma.notificationDelivery.findUnique.mockResolvedValue({
      destination: "+5511999999999",
    });

    const result = await handler({
      event: {
        data: {
          sourceMessageId: "wamid.inbound.1",
          replyMessageId: "wamid.inbound.1",
          phoneE164: "not-a-phone",
          actionKey: "open_weekly_analysis:2026-04-13",
          receivedAt: "2026-04-13T12:00:00.000Z",
          receiptId: "receipt-1",
        },
      },
      step: buildStepRunner(),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "sent",
        receiptId: "receipt-1",
      })
    );
    expect(mockSendMetaCloudTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        destination: "+5511999999999",
      })
    );
    expect(mockFindByUserPeriodAction).not.toHaveBeenCalled();
  });

  it("sends follow-up when receipt was recovered from stale PROCESSING", async () => {
    mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PENDING",
      error: null,
      meta: {
        phoneE164: "+5511999999999",
        recoveredFromStaleProcessing: true,
      },
      receivedAt: new Date("2026-04-13T12:00:00.000Z"),
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: new Date("2026-04-13T12:00:00.000Z"),
      updatedAt: new Date("2026-04-13T12:00:00.000Z"),
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      phone: null,
    });
    mockedPrisma.notificationDelivery.findUnique.mockResolvedValue({
      destination: "+5511999999999",
    });

    const result = await handler({
      event: {
        data: {
          sourceMessageId: "wamid.inbound.1",
          replyMessageId: "wamid.inbound.1",
          phoneE164: "+5511999999999",
          actionKey: "open_weekly_analysis:2026-04-13",
          receivedAt: "2026-04-13T12:00:00.000Z",
          receiptId: "receipt-1",
        },
      },
      step: buildStepRunner(),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "sent",
        receiptId: "receipt-1",
      })
    );
    expect(mockSendMetaCloudTextMessage).toHaveBeenCalled();
    expect(mockMarkSent).toHaveBeenCalled();
  });

  it("marks receipt as FAILED with empty_followup_payload when composition is empty", async () => {
    mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PENDING",
      error: null,
      meta: {
        phoneE164: "+5511999999999",
      },
      receivedAt: new Date("2026-04-13T12:00:00.000Z"),
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: new Date("2026-04-13T12:00:00.000Z"),
      updatedAt: new Date("2026-04-13T12:00:00.000Z"),
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      phone: "+5511999999999",
    });
    mockedPrisma.notificationDelivery.findUnique.mockResolvedValue({
      destination: "+5511999999999",
    });
    mockBuildWeeklyAnalysisPayloadsForPeriod.mockResolvedValue({
      generationMode: "ai",
      fallbackReason: null,
      payloads: [],
    });

    await expect(
      handler({
        event: {
          data: {
            sourceMessageId: "wamid.inbound.1",
            replyMessageId: "wamid.inbound.1",
            phoneE164: "+5511999999999",
            actionKey: "open_weekly_analysis:2026-04-13",
            receivedAt: "2026-04-13T12:00:00.000Z",
            receiptId: "receipt-1",
          },
        },
        step: buildStepRunner(),
      })
    ).rejects.toThrow("Weekly analysis follow-up payload was empty.");

    expect(mockMarkFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "receipt-1",
        status: "FAILED",
        meta: expect.objectContaining({
          failure_class: "empty_followup_payload",
        }),
      })
    );
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "empty_followup_payload",
        }),
      })
    );
  });

  it("sends pre-generated text directly without running the AI pipeline", async () => {
    mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PENDING",
      error: null,
      meta: {},
      receivedAt: new Date("2026-04-13T12:00:00.000Z"),
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: new Date("2026-04-13T12:00:00.000Z"),
      updatedAt: new Date("2026-04-13T12:00:00.000Z"),
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      phone: "+5511999999999",
    });
    mockedPrisma.notificationDelivery.findUnique.mockResolvedValue({
      destination: "+5511999999999",
    });
    mockedPrisma.notificationRun.findUnique.mockResolvedValue({
      meta: {
        preGeneratedFollowupText: "Análise pré-gerada da semana.",
        preGeneratedFollowupGenerationMode: "ai",
        preGeneratedAt: "2026-04-14T04:00:00.000Z",
      },
    });

    const result = await handler({
      event: {
        data: {
          sourceMessageId: "wamid.inbound.1",
          replyMessageId: "wamid.inbound.1",
          phoneE164: "+5511999999999",
          actionKey: "open_weekly_analysis:2026-04-13",
          receivedAt: "2026-04-13T12:00:00.000Z",
          receiptId: "receipt-1",
        },
      },
      step: buildStepRunner(),
    });

    expect(result).toEqual(
      expect.objectContaining({ status: "sent", receiptId: "receipt-1" })
    );
    expect(mockSendMetaCloudTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({ body: "Análise pré-gerada da semana." })
    );
    expect(mockCountWeeklyTransactions).not.toHaveBeenCalled();
    expect(mockBuildWeeklyAnalysisPayloadsForPeriod).not.toHaveBeenCalled();
  });

  it("ignores when receipt is already SENT", async () => {
    mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "SENT",
      error: null,
      meta: {},
      receivedAt: new Date("2026-04-13T12:00:00.000Z"),
      processedAt: null,
      sentAt: new Date("2026-04-13T12:00:01.000Z"),
      failedAt: null,
      createdAt: new Date("2026-04-13T12:00:00.000Z"),
      updatedAt: new Date("2026-04-13T12:00:01.000Z"),
    });

    const result = await handler({
      event: {
        data: {
          sourceMessageId: "wamid.inbound.1",
          replyMessageId: "wamid.inbound.1",
          phoneE164: "+5511999999999",
          actionKey: "open_weekly_analysis:2026-04-13",
          receivedAt: "2026-04-13T12:00:00.000Z",
          receiptId: "receipt-1",
        },
      },
      step: buildStepRunner(),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "ignored",
        reason: "already_sent",
      })
    );
    expect(mockClaimPendingReceipt).not.toHaveBeenCalled();
    expect(mockSendMetaCloudTextMessage).not.toHaveBeenCalled();
  });
});
