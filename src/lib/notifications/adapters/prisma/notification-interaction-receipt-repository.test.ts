/** @jest-environment node */

import { createPrismaNotificationInteractionReceiptRepository } from "./notification-interaction-receipt-repository";

function buildCreateParams() {
  return {
    userId: "user-1",
    notificationRunId: "run-1",
    notificationDeliveryId: "delivery-1",
    sourceMessageId: "msg-1",
    replyMessageId: null,
    periodKey: "2026-04-20",
    actionKey: "open_weekly_analysis:2026-04-20",
    meta: { source: "webhook" },
    receivedAt: "2026-04-29T01:00:00.000Z",
  };
}

describe("createPrismaNotificationInteractionReceiptRepository", () => {
  it("createPendingReceipt passes required fields and no unknown columns to Prisma", async () => {
    const mockCreate = jest.fn().mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "msg-1",
      replyMessageId: null,
      periodKey: "2026-04-20",
      actionKey: "open_weekly_analysis:2026-04-20",
      status: "PENDING",
      error: null,
      meta: {},
      receivedAt: new Date("2026-04-29T01:00:00.000Z"),
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: new Date("2026-04-29T01:00:00.000Z"),
      updatedAt: new Date("2026-04-29T01:00:00.000Z"),
    });

    const fakePrisma = {
      notificationInteractionReceipt: { create: mockCreate },
    } as never;

    const repo = createPrismaNotificationInteractionReceiptRepository(fakePrisma);
    await repo.createPendingReceipt(buildCreateParams());

    const data = mockCreate.mock.calls[0][0].data;
    expect(data.status).toBe("PENDING");
    expect(data.userId).toBe("user-1");
    // provider must NOT appear — the column was dropped via migration
    expect(data).not.toHaveProperty("provider");
    expect(data).not.toHaveProperty("providerRef");
  });

  it("upsertPendingReceipt passes required fields and no unknown columns to Prisma", async () => {
    const mockUpsert = jest.fn().mockResolvedValue({
      id: "receipt-1",
      userId: "user-1",
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      sourceMessageId: "msg-1",
      replyMessageId: null,
      periodKey: "2026-04-20",
      actionKey: "open_weekly_analysis:2026-04-20",
      status: "PENDING",
      error: null,
      meta: {},
      receivedAt: new Date("2026-04-29T01:00:00.000Z"),
      processedAt: null,
      sentAt: null,
      failedAt: null,
      createdAt: new Date("2026-04-29T01:00:00.000Z"),
      updatedAt: new Date("2026-04-29T01:00:00.000Z"),
    });

    const fakePrisma = {
      notificationInteractionReceipt: { upsert: mockUpsert },
    } as never;

    const repo = createPrismaNotificationInteractionReceiptRepository(fakePrisma);
    await repo.upsertPendingReceipt(buildCreateParams());

    const createData = mockUpsert.mock.calls[0][0].create;
    expect(createData.status).toBe("PENDING");
    // provider must NOT appear — the column was dropped via migration
    expect(createData).not.toHaveProperty("provider");
    expect(createData).not.toHaveProperty("providerRef");
  });
});
