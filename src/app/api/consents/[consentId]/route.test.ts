jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/open-finance/api", () => ({
  revokeConsent: jest.fn(),
}));
const { revokeConsent } = jest.requireMock("@/open-finance/api");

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
    expect(body).toEqual({ message: "Consent revoked successfully" });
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
});
