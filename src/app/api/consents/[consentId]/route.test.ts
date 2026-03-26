jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/open-finance/api", () => ({
  revokeConsent: jest.fn(),
}));
const { revokeConsent } = jest.requireMock("@/open-finance/api");

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
    user: {
      findUnique: jest.fn(),
    },
    consent: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    resource: {
      updateMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

import { ResourceStatus } from "@prisma/client";
import { DELETE } from "./route";

describe("DELETE /api/consents/[consentId]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });
    prisma.consent.findUnique.mockResolvedValue({
      consentId: "consent-1",
      userId: "user-1",
    });
    prisma.consent.update.mockResolvedValue({});
    prisma.resource.updateMany.mockResolvedValue({ count: 2 });
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => Promise<number>) =>
        callback(prisma)
    );
    revokeConsent.mockResolvedValue(undefined);
  });

  it("returns 401 when user is not authenticated", async () => {
    auth.mockResolvedValueOnce(null);

    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });

    expect(response.status).toBe(401);
    expect(revokeConsent).not.toHaveBeenCalled();
  });

  it("returns 404 when user is not found", async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);

    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });

    expect(response.status).toBe(404);
    expect(revokeConsent).not.toHaveBeenCalled();
  });

  it("returns 404 when consent does not belong to user", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce(null);

    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });

    expect(response.status).toBe(404);
    expect(revokeConsent).not.toHaveBeenCalled();
  });

  it("revokes consent and marks consent resources as unavailable", async () => {
    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ message: "Consentimento revogado com sucesso" });
    expect(revokeConsent).toHaveBeenCalledWith("consent-1");
    expect(prisma.consent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { consentId: "consent-1", userId: "user-1" },
        data: expect.objectContaining({
          status: "REJECTED",
          statusUpdateDateTime: expect.any(Date),
        }),
      })
    );
    expect(prisma.resource.updateMany).toHaveBeenCalledWith({
      where: {
        consentId: "consent-1",
        status: { not: ResourceStatus.UNAVAILABLE },
      },
      data: { status: ResourceStatus.UNAVAILABLE },
    });
  });

  it("returns 500 and does not update DB when revokeConsent fails", async () => {
    revokeConsent.mockRejectedValueOnce(new Error("Open Finance API error"));

    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });

    expect(response.status).toBe(500);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("returns 500 when consent query fails", async () => {
    prisma.consent.findUnique.mockRejectedValueOnce(
      new Error("Database read failed")
    );

    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });

    expect(response.status).toBe(500);
    expect(prisma.consent.findUnique).toHaveBeenCalledTimes(1);
    expect(revokeConsent).not.toHaveBeenCalled();
  });

  it("returns 500 and captures partial failure when upstream revoke succeeds but local transaction fails", async () => {
    prisma.$transaction.mockRejectedValueOnce(
      new Error("Could not persist local revocation")
    );

    const response = await DELETE(new Request("http://localhost"), {
      params: { consentId: "consent-1" },
    });

    expect(response.status).toBe(500);
    expect(revokeConsent).toHaveBeenCalledWith("consent-1");
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          scope: "consents.delete",
          failureType: "upstream_revoked_local_persist_failed",
        }),
        extra: expect.objectContaining({
          consentId: "consent-1",
          userId: "user-1",
        }),
      })
    );
  });
});
