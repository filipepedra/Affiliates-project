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
    consent: { findMany: jest.fn() },
  },
}));

const mockRevokeConsent = jest.fn();
jest.mock("@/open-finance/api", () => ({
  revokeConsent: (...args: unknown[]) => mockRevokeConsent(...args),
}));

const mockTokenManagerCleanup = jest.fn();
jest.mock("@/open-finance/openFinanceTokenManager", () => ({
  openFinanceTokenManager: {
    cleanup: (...args: unknown[]) => mockTokenManagerCleanup(...args),
  },
}));

const mockedPrisma = prisma as unknown as {
  $transaction: jest.Mock;
  user: { findUnique: jest.Mock };
  splitGroup: { findMany: jest.Mock };
  consent: { findMany: jest.Mock };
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
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
    });
    mockedPrisma.consent.findMany.mockResolvedValue([]);
    mockRevokeConsent.mockResolvedValue(undefined);
    mockTokenManagerCleanup.mockReturnValue(undefined);
  });

  afterAll(() => {
    process.env.CLERK_WEBHOOK_SECRET = originalSecret;
  });

  it("returns 400 when svix headers are missing", async () => {
    const request = new Request("https://example.com/api/webhooks/clerk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildUserDeletedEvent()),
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Missing webhook headers.");
    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 500 when CLERK_WEBHOOK_SECRET is not set", async () => {
    delete process.env.CLERK_WEBHOOK_SECRET;

    const request = buildRequest(buildUserDeletedEvent());
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.error).toBe("Webhook is not configured.");
    expect(mockedSentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "configuration_missing",
        }),
      })
    );
  });

  it("returns 401 when svix signature is invalid", async () => {
    mockVerify.mockImplementation(() => {
      throw new Error("Invalid signature");
    });

    const request = buildRequest(buildUserDeletedEvent());
    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(401);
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

    const request = buildRequest({
      type: "user.created",
      data: { id: "clerk_user_123" },
    });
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
    mockedPrisma.$transaction.mockRejectedValue(
      new Error("DB_CONNECTION_FAILURE")
    );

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
  const defaultUser = { id: "user-1", email: "user@example.com" };

  beforeEach(() => {
    jest.clearAllMocks();
    mockedPrisma.user.findUnique.mockResolvedValue(defaultUser);
    mockedPrisma.consent.findMany.mockResolvedValue([]);
    mockRevokeConsent.mockResolvedValue(undefined);
    mockTokenManagerCleanup.mockReturnValue(undefined);
  });

  it("returns early when user is not found", async () => {
    mockedPrisma.user.findUnique.mockResolvedValue(null);

    await deleteUserData("clerk_nonexistent");

    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("deletes all user data in correct order when user exists with no groups", async () => {
    const callOrder: string[] = [];
    const mockTx = buildMockTx({ callOrder });

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    // Credit card dependencies must be deleted before creditCard
    const creditCardTxIdx = callOrder.indexOf("creditCardTransaction");
    const creditCardIdx = callOrder.indexOf("creditCard");
    expect(creditCardTxIdx).toBeLessThan(creditCardIdx);

    const creditCardBillIdx = callOrder.indexOf("creditCardBill");
    expect(creditCardBillIdx).toBeLessThan(creditCardIdx);

    // Resource before consent, consent before user
    const resourceIdx = callOrder.indexOf("resource");
    const consentIdx = callOrder.indexOf("consent");
    const userDeleteIdx = callOrder.indexOf("user.delete");
    expect(resourceIdx).toBeLessThan(consentIdx);
    expect(consentIdx).toBeLessThan(userDeleteIdx);

    // UnifiedTransactions before user
    const unifiedIdx = callOrder.indexOf("unifiedTransactions");
    expect(unifiedIdx).toBeLessThan(userDeleteIdx);

    // user.delete must be last
    expect(userDeleteIdx).toBe(callOrder.length - 1);

    expect(mockTx.user.delete).toHaveBeenCalledWith({
      where: { id: "user-1" },
    });
  });

  it("invokes splitGroupMember.deleteMany with userId for member-only user", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_member");

    expect(mockTx.splitGroupMember.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ userId: "user-1" }]),
        }),
      })
    );
    // Does not attempt to delete groups when none owned
    expect(mockTx.splitGroup.deleteMany).not.toHaveBeenCalled();
    expect(mockTx.splitBalanceCheckpoint.deleteMany).not.toHaveBeenCalled();
  });

  it("invokes creditCard.deleteMany with userId filter", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.creditCard.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
  });

  it("invokes consent.deleteMany with userId filter", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.consent.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
  });

  it("invokes unifiedTransactions.deleteMany with userId filter", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.unifiedTransactions.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
  });

  it("invokes paymentMethod.deleteMany with nested creditCard.userId filter", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.paymentMethod.deleteMany).toHaveBeenCalledWith({
      where: { creditCard: { userId: "user-1" } },
    });
  });

  it("invokes resource.deleteMany with nested consent.userId filter", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.resource.deleteMany).toHaveBeenCalledWith({
      where: { consent: { userId: "user-1" } },
    });
  });

  it("revokes each AUTHORISED consent before the DB transaction", async () => {
    mockedPrisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-A" },
      { consentId: "consent-B" },
    ]);
    const mockTx = buildMockTx();
    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockedPrisma.consent.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1", status: "AUTHORISED" },
      select: { consentId: true },
    });
    expect(mockRevokeConsent).toHaveBeenCalledWith("consent-A");
    expect(mockRevokeConsent).toHaveBeenCalledWith("consent-B");
    expect(mockTokenManagerCleanup).toHaveBeenCalledWith("consent-A");
    expect(mockTokenManagerCleanup).toHaveBeenCalledWith("consent-B");
    // Transaction must still run
    expect(mockedPrisma.$transaction).toHaveBeenCalled();
  });

  it("does not call revokeConsent when user has no AUTHORISED consents", async () => {
    mockedPrisma.consent.findMany.mockResolvedValue([]);
    const mockTx = buildMockTx();
    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockRevokeConsent).not.toHaveBeenCalled();
    expect(mockTokenManagerCleanup).not.toHaveBeenCalled();
    expect(mockedPrisma.$transaction).toHaveBeenCalled();
  });

  it("proceeds with DB deletion even when consent revocation fails", async () => {
    mockedPrisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-fail" },
    ]);
    mockRevokeConsent.mockRejectedValue(new Error("OF_API_ERROR"));
    const mockTx = buildMockTx();
    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await expect(deleteUserData("clerk_user_1")).resolves.toBeUndefined();
    expect(mockedPrisma.$transaction).toHaveBeenCalled();
  });

  it("continues revoking remaining consents when one revocation fails", async () => {
    mockedPrisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-A" },
      { consentId: "consent-B" },
    ]);
    mockRevokeConsent.mockImplementation((id: string) =>
      id === "consent-A"
        ? Promise.reject(new Error("OF_API_ERROR"))
        : Promise.resolve()
    );
    const mockTx = buildMockTx();
    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockRevokeConsent).toHaveBeenCalledWith("consent-A");
    expect(mockRevokeConsent).toHaveBeenCalledWith("consent-B");
    expect(mockTokenManagerCleanup).toHaveBeenCalledWith("consent-A");
    expect(mockTokenManagerCleanup).toHaveBeenCalledWith("consent-B");
    expect(mockedPrisma.$transaction).toHaveBeenCalled();
  });

  it("runs cleanup for a consent even when its revocation throws", async () => {
    mockedPrisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-fail" },
    ]);
    mockRevokeConsent.mockRejectedValue(new Error("OF_API_ERROR"));
    const mockTx = buildMockTx();
    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTokenManagerCleanup).toHaveBeenCalledWith("consent-fail");
  });

  it("completes all revocations before starting the DB transaction", async () => {
    const callOrder: string[] = [];
    mockedPrisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-A" },
    ]);
    mockRevokeConsent.mockImplementation(async () => {
      callOrder.push("revokeConsent");
    });
    mockTokenManagerCleanup.mockImplementation(() => {
      callOrder.push("cleanup");
    });
    const mockTx = buildMockTx({ callOrder });
    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) => {
        callOrder.push("transaction");
        return fn(mockTx);
      }
    );

    await deleteUserData("clerk_user_1");

    expect(callOrder.indexOf("revokeConsent")).toBeLessThan(
      callOrder.indexOf("transaction")
    );
    expect(callOrder.indexOf("cleanup")).toBeLessThan(
      callOrder.indexOf("transaction")
    );
  });

  it("includes user.email in splitGroupInvitation filter", async () => {
    const mockTx = buildMockTx();

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.splitGroupInvitation.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ email: "user@example.com" }]),
        }),
      })
    );
  });

  it("deletes group-related data when user owns groups", async () => {
    const mockTx = buildMockTx({
      ownedGroups: [{ id: "group-1" }, { id: "group-2" }],
    });

    mockedPrisma.$transaction.mockImplementation(
      async (fn: (tx: ReturnType<typeof buildMockTx>) => Promise<void>) =>
        fn(mockTx)
    );

    await deleteUserData("clerk_user_1");

    expect(mockTx.splitGroup.deleteMany).toHaveBeenCalledWith({
      where: { createdByUserId: "user-1" },
    });
    expect(mockTx.splitSettlement.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { groupId: { in: ["group-1", "group-2"] } },
          ]),
        }),
      })
    );
    expect(mockTx.splitBalanceCheckpoint.deleteMany).toHaveBeenCalledWith({
      where: { groupId: { in: ["group-1", "group-2"] } },
    });
  });
});

// ─── helpers ────────────────────────────────────────────────────────────────

function buildMockTx(opts?: {
  ownedGroups?: { id: string }[];
  callOrder?: string[];
}) {
  const { ownedGroups = [], callOrder } = opts ?? {};

  function track(name: string) {
    callOrder?.push(name);
  }

  return {
    user: {
      delete: jest.fn().mockImplementation(() => {
        track("user.delete");
      }),
    },
    splitGroup: {
      findMany: jest.fn().mockResolvedValue(ownedGroups),
      deleteMany: jest.fn().mockImplementation(() => {
        track("splitGroup");
      }),
    },
    splitSettlement: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("splitSettlement");
      }),
    },
    transactionSplitParticipant: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("transactionSplitParticipant");
      }),
    },
    transactionSplit: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("transactionSplit");
      }),
    },
    splitBalanceCheckpoint: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("splitBalanceCheckpoint");
      }),
    },
    splitGroupInvitation: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("splitGroupInvitation");
      }),
    },
    splitGroupMember: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("splitGroupMember");
      }),
    },
    creditCardTransaction: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("creditCardTransaction");
      }),
    },
    paymentMethod: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("paymentMethod");
      }),
    },
    creditCardBillFinanceCharge: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("creditCardBillFinanceCharge");
      }),
    },
    creditCardBillPayment: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("creditCardBillPayment");
      }),
    },
    creditCardLimits: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("creditCardLimits");
      }),
    },
    creditCardBill: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("creditCardBill");
      }),
    },
    creditCard: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("creditCard");
      }),
    },
    resource: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("resource");
      }),
    },
    consent: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("consent");
      }),
    },
    unifiedTransactions: {
      deleteMany: jest.fn().mockImplementation(() => {
        track("unifiedTransactions");
      }),
    },
  };
}
