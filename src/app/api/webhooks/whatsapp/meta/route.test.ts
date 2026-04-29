/** @jest-environment node */

import { createHmac } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { prismaNotificationInteractionReceiptRepository } from "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository";
import { classifyWebhookFailureClass } from "@/lib/notifications/control-plane/weekly-analysis-interaction-ingest";
import { GET, POST } from "./route";

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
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
const mockedSentry = Sentry as unknown as {
  captureException: jest.Mock;
  captureMessage: jest.Mock;
};

function signBody(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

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
                  type: "interactive",
                  interactive: {
                    type: "button_reply",
                    button_reply: {
                      id: "open_weekly_analysis:2026-04-13",
                      title: "Ver análise",
                    },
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

function buildButtonQuickReplyPayload(): Record<string, unknown> {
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

function buildQuickReplyPayloadWithContext(providerMessageId: string) {
  const payload = buildQuickReplyPayload() as {
    entry: Array<{
      changes: Array<{
        value: {
          messages?: Array<Record<string, unknown>>;
        };
      }>;
    }>;
  };

  const message = payload.entry[0]?.changes[0]?.value.messages?.[0];
  if (message) {
    Object.assign(message, {
      context: {
        id: providerMessageId,
      },
    });
  }

  return payload;
}

function buildQuickReplyPayloadInSecondChange(): Record<string, unknown> {
  const interactivePayload = buildQuickReplyPayload() as {
    entry: Array<{
      id: string;
      changes: Array<{
        value: Record<string, unknown>;
      }>;
    }>;
  };

  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "entry-1",
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              statuses: [
                {
                  id: "wamid.outbound.123",
                  status: "delivered",
                  recipient_id: "5511999999999",
                  timestamp: "1776949000",
                },
              ],
            },
          },
        ],
      },
      interactivePayload.entry[0],
    ],
  };
}

function buildStatusPayload(params: {
  providerMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp?: string;
}) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "entry-1",
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              statuses: [
                {
                  id: params.providerMessageId,
                  status: params.status,
                  recipient_id: "5511999999999",
                  timestamp: params.timestamp ?? "1776949000",
                  errors:
                    params.status === "failed"
                      ? [
                          {
                            code: 131047,
                            title: "Re-engagement message",
                            message: "Cannot deliver message to this user",
                          },
                        ]
                      : undefined,
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

describe("/api/webhooks/whatsapp/meta", () => {
  const originalVerifyToken = process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN;
  const originalAppSecret = process.env.WHATSAPP_META_APP_SECRET;
  const originalProcessingStaleThresholdSec =
    process.env.PROCESSING_STALE_THRESHOLD_SEC;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = "verify-token";
    process.env.WHATSAPP_META_APP_SECRET = "app-secret";
    process.env.PROCESSING_STALE_THRESHOLD_SEC = "300";
  });

  afterAll(() => {
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = originalVerifyToken;
    process.env.WHATSAPP_META_APP_SECRET = originalAppSecret;
    process.env.PROCESSING_STALE_THRESHOLD_SEC =
      originalProcessingStaleThresholdSec;
  });

  it("returns the challenge on subscription verification", async () => {
    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta?hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=challenge-123"
    );

    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("challenge-123");
  });

  it("ignores non interactive webhook payloads", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      ignored: true,
      ignoreReason: "unsupported_or_missing_quick_reply",
      statusesHandled: 0,
      correlationId: expect.any(String),
    });
    expect(mockedInngest.send).not.toHaveBeenCalled();
    expect(mockedSentry.captureMessage).toHaveBeenCalledWith(
      "Weekly analysis quick reply ignored during extraction",
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "webhook_quick_reply_extraction",
        }),
      })
    );
  });

  it("enqueues a quick reply interaction and creates the receipt context", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "receipt-1",
      });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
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
      receivedAt: "2026-04-22T00:00:00.000Z",
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        statusesHandled: 0,
        correlationId: expect.any(String),
      })
    );
    expect(mockedPrisma.user.findFirst).toHaveBeenCalledWith({
      where: {
        phone: "+5511999999999",
      },
      select: {
        id: true,
      },
    });
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        notificationRunId: "run-1",
        notificationDeliveryId: "delivery-1",
        sourceMessageId: "wamid.inbound.1",
        periodKey: "2026-04-13",
        actionKey: "open_weekly_analysis:2026-04-13",
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        actionKey: "open_weekly_analysis:2026-04-13",
        extractedMessageType: "interactive",
        receiptId: "receipt-1",
        notificationRunId: "run-1",
        notificationDeliveryId: "delivery-1",
        runtimePeriodKey: "2026-04-13",
        phoneE164: "+5511999999999",
      }),
    });
  });

  it("extracts quick reply when payload message type is button", async () => {
    const body = JSON.stringify(buildButtonQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        actionKey: "open_weekly_analysis:2026-04-13",
        extractedMessageType: "button",
        receiptId: "receipt-1",
      }),
    });
  });

  it("ignores quick reply webhooks when a receipt is already pending", async () => {
    const nowIso = new Date().toISOString();
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedReceiptRepository.findByUserPeriodAction.mockReset();
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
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
      receivedAt: nowIso,
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        ignored: true,
        statusesHandled: 0,
        ignoreReason: "already_pending",
      })
    );
    expect(mockedReceiptRepository.upsertPendingReceipt).not.toHaveBeenCalled();
    expect(mockedInngest.send).not.toHaveBeenCalled();
    expect(mockedSentry.captureMessage).toHaveBeenCalledWith(
      "Weekly analysis quick reply ignored by dedupe guard",
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "webhook_dedupe_guard",
        }),
      })
    );
  });

  it("reactivates stale PROCESSING receipts and re-enqueues interaction", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PROCESSING",
      error: null,
      meta: {},
      receivedAt: "2026-04-22T00:00:00.000Z",
      processedAt: "2026-04-22T00:00:00.000Z",
      sentAt: null,
      failedAt: null,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z",
    });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        statusesHandled: 0,
      })
    );
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalled();
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        receiptId: "receipt-1",
      }),
    });
  });

  it("ignores recent PROCESSING receipts with explicit ignoreReason", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    const nowIso = new Date().toISOString();
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "wamid.inbound.1",
      replyMessageId: "wamid.inbound.1",
      periodKey: "2026-04-13",
      actionKey: "open_weekly_analysis:2026-04-13",
      status: "PROCESSING",
      error: null,
      meta: {},
      receivedAt: nowIso,
      processedAt: nowIso,
      sentAt: null,
      failedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        ignored: true,
        ignoreReason: "already_processing_recent",
      })
    );
    expect(mockedReceiptRepository.upsertPendingReceipt).not.toHaveBeenCalled();
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("ignores SENT receipts with already_sent_for_period reason", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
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
      receivedAt: "2026-04-22T00:00:00.000Z",
      processedAt: "2026-04-22T00:00:30.000Z",
      sentAt: "2026-04-22T00:01:00.000Z",
      failedAt: null,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:01:00.000Z",
    });

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        ignored: true,
        ignoreReason: "already_sent_for_period",
      })
    );
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("keeps statusesHandled when quick reply is ignored as duplicate", async () => {
    const nowIso = new Date().toISOString();
    const payloadObject = buildQuickReplyPayload() as {
      entry: Array<{ changes: Array<{ value: Record<string, unknown> }> }>;
    };
    const changeValue = payloadObject.entry[0]?.changes[0]?.value;
    if (changeValue) {
      Object.assign(changeValue, {
        statuses: [
          {
            id: "wamid.outbound.dup",
            status: "delivered",
            recipient_id: "5511999999999",
            timestamp: "1776949000",
          },
        ],
      });
    }
    const body = JSON.stringify(payloadObject);

    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-dup",
      status: "QUEUED",
      destination: "+5511999999999",
      meta: { provider: "meta_cloud_api" },
    });
    mockedPrisma.notificationDelivery.update.mockResolvedValue({
      id: "delivery-dup",
    });
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue({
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
      receivedAt: nowIso,
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        ignored: true,
        statusesHandled: 1,
        ignoreReason: "already_pending",
      })
    );
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("resolves context from canonical manualretry runtime period keys", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-manual-1",
      periodKey: "2026-04-13:manualretry:run-manual-1",
      notificationDeliveries: [{ id: "delivery-manual-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "receipt-manual-1",
      });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-manual-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedPrisma.notificationRun.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { periodKey: "2026-04-13" },
            {
              periodKey: {
                startsWith: "2026-04-13:manualretry:",
              },
            },
          ]),
        }),
      })
    );
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        runtimePeriodKey: "2026-04-13:manualretry:run-manual-1",
        phoneE164: "+5511999999999",
      }),
    });
  });

  it("resolves context from interactive context message id with normalized destination", async () => {
    const body = JSON.stringify(
      buildQuickReplyPayloadWithContext("wamid.outbound.ctx")
    );
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValueOnce({
      id: "delivery-ctx",
      periodKey: "2026-04-13:manualretry:run-ctx",
      destination: "5511999999999",
      notificationRun: {
        id: "run-ctx",
        userId: "user-ctx",
        periodKey: "2026-04-13:manualretry:run-ctx",
      },
    });
    mockedReceiptRepository.findByUserPeriodAction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "receipt-ctx",
      });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-ctx",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedPrisma.user.findFirst).not.toHaveBeenCalled();
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        receiptId: "receipt-ctx",
        notificationRunId: "run-ctx",
        notificationDeliveryId: "delivery-ctx",
        contextMessageId: "wamid.outbound.ctx",
        phoneE164: "+5511999999999",
      }),
    });
  });

  it("ignores provider-context ownership mismatches and falls back to user period context", async () => {
    const body = JSON.stringify(
      buildQuickReplyPayloadWithContext("wamid.outbound.ctx")
    );
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValueOnce({
      id: "delivery-ctx",
      periodKey: "2026-04-13:manualretry:run-ctx",
      destination: "+5511000000000",
      notificationRun: {
        id: "run-ctx",
        userId: "user-ctx",
        periodKey: "2026-04-13:manualretry:run-ctx",
      },
    });
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-1",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "receipt-1" });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedPrisma.user.findFirst).toHaveBeenCalled();
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        notificationRunId: "run-1",
        notificationDeliveryId: "delivery-1",
      }),
    });
  });

  it("returns opaque webhook failures instead of internal error text", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction.mockResolvedValue(null);
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockRejectedValue(
      new Error("INTERNAL_SECRET_DETAILS_SHOULD_NOT_LEAK")
    );

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload.error).toBe("Webhook processing failed.");
    expect(payload.error).not.toContain("INTERNAL_SECRET_DETAILS");
  });

  it("returns 401 (not 500) when WHATSAPP_META_APP_SECRET is not configured — regression guard", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    const originalSecret = process.env.WHATSAPP_META_APP_SECRET;
    process.env.WHATSAPP_META_APP_SECRET = "";

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    process.env.WHATSAPP_META_APP_SECRET = originalSecret;

    expect(response.status).toBe(401);
    expect(payload.success).toBe(false);
    expect(mockedSentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "configuration_missing",
        }),
      })
    );
  });

  it("returns 401 on invalid webhook signature and logs signature failure", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": "sha256=invalid-signature",
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload).toEqual(
      expect.objectContaining({
        success: false,
        error: "Webhook signature verification failed.",
        correlationId: expect.any(String),
      })
    );
    expect(mockedSentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "webhook_signature_verification",
          failure_class: "signature_verification_failed",
        }),
      })
    );
    expect(warnSpy).toHaveBeenCalledWith(
      "whatsapp_meta_webhook_signature_invalid",
      expect.objectContaining({
        correlationId: expect.any(String),
        failureClass: "signature_verification_failed",
      })
    );

    warnSpy.mockRestore();
  });

  it("ignores webhook when fallback cannot resolve user", async () => {
    const payload = buildQuickReplyPayloadWithContext("wamid.outbound.ctx") as {
      entry: Array<{
        changes: Array<{
          value: {
            messages?: Array<{
              from?: string;
            }>;
          };
        }>;
      }>;
    };
    if (payload.entry[0]?.changes[0]?.value.messages?.[0]) {
      payload.entry[0].changes[0].value.messages[0].from = "5511000000000";
    }
    const body = JSON.stringify(payload);

    mockedPrisma.notificationDelivery.findFirst.mockResolvedValueOnce({
      id: "delivery-ctx",
      periodKey: "2026-04-13:manualretry:run-ctx",
      destination: "+5511999999999",
      notificationRun: {
        id: "run-ctx",
        userId: "user-ctx",
        periodKey: "2026-04-13:manualretry:run-ctx",
      },
    });
    mockedPrisma.user.findFirst.mockResolvedValue(null);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const responseBody = await response.json();
    expect(response.status).toBe(200);
    expect(responseBody).toEqual(
      expect.objectContaining({
        success: true,
        ignored: true,
        ignoreReason: "user_not_resolved",
      })
    );
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("ignores webhook when fallback cannot find compatible run", async () => {
    const body = JSON.stringify(buildQuickReplyPayload());
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue(null);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const responseBody = await response.json();
    expect(response.status).toBe(200);
    expect(responseBody).toEqual(
      expect.objectContaining({
        success: true,
        ignored: true,
        ignoreReason: "context_not_resolved",
      })
    );
    expect(mockedInngest.send).not.toHaveBeenCalled();
  });

  it("extracts quick-reply events even when they are not in entry[0].changes[0]", async () => {
    const body = JSON.stringify(buildQuickReplyPayloadInSecondChange());
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-status",
      status: "QUEUED",
      destination: "+5511999999999",
      meta: { provider: "meta_cloud_api" },
    });
    mockedPrisma.notificationDelivery.update.mockResolvedValue({
      id: "delivery-status",
    });
    mockedPrisma.user.findFirst.mockResolvedValue({ id: "user-1" });
    mockedPrisma.notificationRun.findFirst.mockResolvedValue({
      id: "run-1",
      periodKey: "2026-04-13:manualretry:run-manual-1",
      notificationDeliveries: [{ id: "delivery-1" }],
    });
    mockedReceiptRepository.findByUserPeriodAction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "receipt-1" });
    mockedReceiptRepository.upsertPendingReceipt.mockResolvedValue({
      id: "receipt-1",
    });
    mockedInngest.send.mockResolvedValue(undefined);

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        statusesHandled: 1,
      })
    );
    expect(mockedReceiptRepository.upsertPendingReceipt).toHaveBeenCalled();
    expect(mockedInngest.send).toHaveBeenCalledWith({
      name: "notifications/whatsapp.interaction.received",
      data: expect.objectContaining({
        actionKey: "open_weekly_analysis:2026-04-13",
      }),
    });
  });

  it("marks delivery as SENT when status webhook reports delivered", async () => {
    const body = JSON.stringify(
      buildStatusPayload({
        providerMessageId: "wamid.outbound.1",
        status: "delivered",
      })
    );
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-1",
      status: "QUEUED",
      destination: "+5511999999999",
      meta: { provider: "meta_cloud_api" },
    });
    mockedPrisma.notificationDelivery.update.mockResolvedValue({
      id: "delivery-1",
    });

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        statusesHandled: 1,
        correlationId: expect.any(String),
      })
    );
    expect(mockedPrisma.notificationDelivery.findFirst).toHaveBeenCalledWith({
      where: {
        providerMessageId: "wamid.outbound.1",
      },
      select: {
        id: true,
        status: true,
        destination: true,
        meta: true,
      },
    });
    expect(mockedPrisma.notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "delivery-1",
        },
        data: expect.objectContaining({
          status: "SENT",
          error: null,
        }),
      })
    );
  });

  it("marks delivery as FAILED when status webhook reports failed", async () => {
    const body = JSON.stringify(
      buildStatusPayload({
        providerMessageId: "wamid.outbound.2",
        status: "failed",
      })
    );
    mockedPrisma.notificationDelivery.findFirst.mockResolvedValue({
      id: "delivery-2",
      status: "QUEUED",
      destination: "+5511999999999",
      meta: { provider: "meta_cloud_api" },
    });
    mockedPrisma.notificationDelivery.update.mockResolvedValue({
      id: "delivery-2",
    });

    const request = new Request(
      "https://example.com/api/webhooks/whatsapp/meta",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signBody(body, "app-secret"),
        },
        body,
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        success: true,
        statusesHandled: 1,
        correlationId: expect.any(String),
      })
    );
    expect(mockedPrisma.notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "delivery-2",
        },
        data: expect.objectContaining({
          status: "FAILED",
          error: "Cannot deliver message to this user",
        }),
      })
    );
  });
});

describe("classifyWebhookFailureClass", () => {
  it.each([
    ["missing x-hub-signature-256 header", "signature_verification_failed"],
    [
      "Webhook quick reply could not be resolved to a user.",
      "user_resolution_failed",
    ],
    [
      "Webhook quick reply could not find the weekly analysis context.",
      "context_resolution_failed",
    ],
    ["inngest enqueue failed", "event_enqueue_failed"],
    ["context metadata attached", "webhook_processing_failed"],
    ["some unknown failure", "webhook_processing_failed"],
  ])("classifies '%s' as '%s'", (message, expected) => {
    expect(classifyWebhookFailureClass(new Error(message))).toBe(expected);
  });
});
