/** @jest-environment node */

import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { POST, deleteUserData } from "../route";

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

const mockVerify = jest.fn();
jest.mock("svix", () => ({
  Webhook: jest.fn().mockImplementation(() => ({
    verify: mockVerify,
  })),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
    user: { findUnique: jest.fn() },
    splitGroup: { findMany: jest.fn() },
  },
}));

const mockedPrisma = prisma as unknown as {
  $transaction: jest.Mock;
  user: { findUnique: jest.Mock };
  splitGroup: { findMany: jest.Mock };
};

const mockedSentry = Sentry as unknown as {
  captureException: jest.Mock;
};

function buildRequest(
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request("https://example.com/api/webhooks/clerk", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": "msg_id",
      "svix-timestamp": "1700000000",
      "svix-signature": "v1,test-sig",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function buildUserDeletedEvent(clerkId = "clerk_user_123") {
  return { type: "user.deleted", data: { id: clerkId, deleted: true } };
}

describe("POST /api/webhooks/clerk", () => {
  const originalSecret = process.env.CLERK_WEBHOOK_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CLERK_WEBHOOK_SECRET = "whsec_test_secret";
  });

  afterAll(() => {
    process.env.CLERK_WEBHOOK_SECRET = originalSecret;
  });

  it("returns 400 when CLERK_WEBHOOK_SECRET is not set", async () => {
    delete process.env.CLERK_WEBHOOK_SECRET;

    const request = buildRequest(buildUserDeletedEvent());
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Webhook signature verification failed.");
    expect(mockedSentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "configuration_missing",
        }),
      })
    );
  });

  it("returns 400 when svix signature is invalid", async () => {
    mockVerify.mockImplementation(() => {
      throw new Error("Invalid signature");
    });

    const request = buildRequest(buildUserDeletedEvent());
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Webhook signature verification failed.");
    expect(mockedSentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "signature_verification_failed",
        }),
      })
    );
  });

  it("ignores non user.deleted events", async () => {
    mockVerify.mockReturnValue({
      type: "user.created",
      data: { id: "clerk_user_123" },
    });

    const request = buildRequest({ type: "user.created", data: { id: "clerk_user_123" } });
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.ignored).toBe(true);
    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 400 when user.deleted event has no id", async () => {
    mockVerify.mockReturnValue({
      type: "user.deleted",
      data: { id: undefined, deleted: true },
    });

    const request = buildRequest({ type: "user.deleted", data: {} });
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Missing user id in event.");
  });

  it("calls $transaction and returns 200 for valid user.deleted event", async () => {
    mockVerify.mockReturnValue(buildUserDeletedEvent("clerk_user_123"));
    mockedPrisma.$transaction.mockResolvedValue(undefined);

    const request = buildRequest(buildUserDeletedEvent("clerk_user_123"));
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.correlationId).toEqual(expect.any(String));
    expect(mockedPrisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 30000 }
    );
  });

  it("returns 500 and captures exception when transaction throws", async () => {
    mockVerify.mockReturnValue(buildUserDeletedEvent("clerk_user_123"));
    mockedPrisma.$transaction.mockRejectedValue(new Error("DB_CONNECTION_FAILURE"));

    const request = buildRequest(buildUserDeletedEvent("clerk_user_123"));
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Webhook processing failed.");
    expect(body.error).not.toContain("DB_CONNECTION_FAILURE");
    expect(mockedSentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "processing_failed",
        }),
      })
    );
  });
});

describe("deleteUserData", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns early when user is not found", async () => {
    const mockTx = {
      user: { findUnique: jest.fn().mockResolvedValue(null), delete: jest.fn() },
      splitGroup: { findMany: jest.fn(), deleteMany: jest.fn() },
      splitSettlement: { deleteMany: jest.fn() },
      transactionSplitParticipant: { deleteMany: jest.fn() },
      transactionSplit: { deleteMany: jest.fn() },
      splitBalanceCheckpoint: { deleteMany: jest.fn() },
      splitGroupInvitation: { deleteMany: jest.fn() },
      splitGroupMember: { deleteMany: jest.fn() },
      creditCardTransaction: { deleteMany: jest.fn() },
      paymentMethod: { deleteMany: jest.fn() },
      creditCardBillFinanceCharge: { deleteMany: jest.fn() },
      creditCardBillPayment: { deleteMany: jest.fn() },
      creditCardLimits: { deleteMany: jest.fn() },
      creditCardBill: { deleteMany: jest.fn() },
      creditCard: { deleteMany: jest.fn() },
      resource: { deleteMany: jest.fn() },
      consent: { deleteMany: jest.fn() },
      unifiedTransactions: { deleteMany: jest.fn() },
    };

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockTx) => Promise<void>) => fn(mockTx)
    );

    await deleteUserData("clerk_nonexistent");

    expect(mockTx.user.delete).not.toHaveBeenCalled();
    expect(mockTx.consent.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes all user data in correct order when user exists with no groups", async () => {
    const callOrder: string[] = [];
    const mockTx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: "user-1" }),
        delete: jest.fn().mockImplementation(() => { callOrder.push("user.delete"); }),
      },
      splitGroup: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
      },
      splitSettlement: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("splitSettlement"); }) },
      transactionSplitParticipant: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("transactionSplitParticipant"); }) },
      transactionSplit: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("transactionSplit"); }) },
      splitBalanceCheckpoint: { deleteMany: jest.fn() },
      splitGroupInvitation: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("splitGroupInvitation"); }) },
      splitGroupMember: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("splitGroupMember"); }) },
      creditCardTransaction: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("creditCardTransaction"); }) },
      paymentMethod: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("paymentMethod"); }) },
      creditCardBillFinanceCharge: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("creditCardBillFinanceCharge"); }) },
      creditCardBillPayment: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("creditCardBillPayment"); }) },
      creditCardLimits: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("creditCardLimits"); }) },
      creditCardBill: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("creditCardBill"); }) },
      creditCard: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("creditCard"); }) },
      resource: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("resource"); }) },
      consent: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("consent"); }) },
      unifiedTransactions: { deleteMany: jest.fn().mockImplementation(() => { callOrder.push("unifiedTransactions"); }) },
    };

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockTx) => Promise<void>) => fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    // Credit card dependencies must be deleted before creditCard
    const creditCardTxIdx = callOrder.indexOf("creditCardTransaction");
    const creditCardIdx = callOrder.indexOf("creditCard");
    expect(creditCardTxIdx).toBeLessThan(creditCardIdx);

    const creditCardBillIdx = callOrder.indexOf("creditCardBill");
    expect(creditCardBillIdx).toBeLessThan(creditCardIdx);

    // Consent must be deleted before user
    const consentIdx = callOrder.indexOf("consent");
    const userDeleteIdx = callOrder.indexOf("user.delete");
    expect(consentIdx).toBeLessThan(userDeleteIdx);

    // Resource must be deleted before consent
    const resourceIdx = callOrder.indexOf("resource");
    expect(resourceIdx).toBeLessThan(consentIdx);

    // UnifiedTransactions before user
    const unifiedIdx = callOrder.indexOf("unifiedTransactions");
    expect(unifiedIdx).toBeLessThan(userDeleteIdx);

    // user.delete must be last
    expect(userDeleteIdx).toBe(callOrder.length - 1);

    expect(mockTx.user.delete).toHaveBeenCalledWith({ where: { id: "user-1" } });
  });

  it("deletes group-related data when user owns groups", async () => {
    const mockTx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: "user-1" }),
        delete: jest.fn(),
      },
      splitGroup: {
        findMany: jest.fn().mockResolvedValue([{ id: "group-1" }, { id: "group-2" }]),
        deleteMany: jest.fn(),
      },
      splitSettlement: { deleteMany: jest.fn() },
      transactionSplitParticipant: { deleteMany: jest.fn() },
      transactionSplit: { deleteMany: jest.fn() },
      splitBalanceCheckpoint: { deleteMany: jest.fn() },
      splitGroupInvitation: { deleteMany: jest.fn() },
      splitGroupMember: { deleteMany: jest.fn() },
      creditCardTransaction: { deleteMany: jest.fn() },
      paymentMethod: { deleteMany: jest.fn() },
      creditCardBillFinanceCharge: { deleteMany: jest.fn() },
      creditCardBillPayment: { deleteMany: jest.fn() },
      creditCardLimits: { deleteMany: jest.fn() },
      creditCardBill: { deleteMany: jest.fn() },
      creditCard: { deleteMany: jest.fn() },
      resource: { deleteMany: jest.fn() },
      consent: { deleteMany: jest.fn() },
      unifiedTransactions: { deleteMany: jest.fn() },
    };

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockTx) => Promise<void>) => fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    // Groups should be deleted
    expect(mockTx.splitGroup.deleteMany).toHaveBeenCalledWith({
      where: { createdByUserId: "user-1" },
    });

    // SplitSettlement should include group filter
    expect(mockTx.splitSettlement.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { groupId: { in: ["group-1", "group-2"] } },
          ]),
        }),
      })
    );

    // Balance checkpoints should be deleted for owned groups
    expect(mockTx.splitBalanceCheckpoint.deleteMany).toHaveBeenCalledWith({
      where: { groupId: { in: ["group-1", "group-2"] } },
    });
  });
});
