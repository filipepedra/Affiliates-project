import { ConsentStatus } from "@prisma/client";
import {
  resolveUserAccountAccessByClerkId,
  upsertUserAccountAccessByRecency,
} from "../user-account-access";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    userAccountAccess: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  },
}));

const { prisma } = jest.requireMock("@/lib/prisma");

function buildAccess({
  userId = "user_1",
  accountId = "acc_1",
  consentId = "consent_new",
  accountDbId = "account-db-1",
  consentStatus = ConsentStatus.AUTHORISED,
  statusUpdateDateTime = new Date("2026-01-01T00:00:00.000Z"),
}: Partial<{
  userId: string;
  accountId: string;
  consentId: string;
  accountDbId: string;
  consentStatus: ConsentStatus | null;
  statusUpdateDateTime: Date | null;
}>) {
  return {
    userId,
    accountId,
    accountDbId,
    consentId,
    consent: {
      consentId,
      status: consentStatus,
      statusUpdateDateTime,
      organizationName: null,
      organizationLogo: null,
    },
  };
}

describe("upsertUserAccountAccessByRecency", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates when absent", async () => {
    prisma.userAccountAccess.findUnique.mockResolvedValue(null);

    const created = buildAccess({
      consentId: "c1",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-01-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.create.mockResolvedValue(created);

    const result = await upsertUserAccountAccessByRecency({
      userId: "u1",
      accountId: "a1",
      accountDbId: "account-db-1",
      consentId: "c1",
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: new Date("2026-01-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          userId: "u1",
          accountId: "a1",
          accountDbId: "account-db-1",
          consentId: "c1",
        },
      })
    );
    expect(result).toBe(created);
  });

  it("re-reads and continues when create hits unique race (P2002)", async () => {
    const existing = buildAccess({
      userId: "u1",
      accountId: "a1",
      accountDbId: "account-db-1",
      consentId: "c1",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-01-01T00:00:00.000Z"),
    });

    prisma.userAccountAccess.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);

    const uniqueError = new Error("Unique constraint failed") as Error & {
      code: string;
    };
    uniqueError.code = "P2002";

    prisma.userAccountAccess.create.mockRejectedValue(uniqueError);

    const result = await upsertUserAccountAccessByRecency({
      userId: "u1",
      accountId: "a1",
      accountDbId: "account-db-1",
      consentId: "c1",
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: new Date("2026-01-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.userAccountAccess.update).not.toHaveBeenCalled();
    expect(result).toBe(existing);
  });

  it("returns existing when consentId is unchanged", async () => {
    const existing = buildAccess({ consentId: "c1" });
    prisma.userAccountAccess.findUnique.mockResolvedValue(existing);

    const result = await upsertUserAccountAccessByRecency({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: existing.consentId,
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: new Date("2026-02-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.update).not.toHaveBeenCalled();
    expect(result).toBe(existing);
  });

  it("keeps existing when incoming consent is older (or ties)", async () => {
    const existing = buildAccess({
      consentId: "c_old",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-03-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.findUnique.mockResolvedValue(existing);

    const result = await upsertUserAccountAccessByRecency({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_new",
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: new Date("2026-02-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.update).not.toHaveBeenCalled();
    expect(result).toBe(existing);
  });

  it("replaces existing when incoming consent is newer", async () => {
    const existing = buildAccess({
      consentId: "c_old",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-02-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.findUnique.mockResolvedValue(existing);

    const updated = buildAccess({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_new",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-03-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.update.mockResolvedValue(updated);

    const result = await upsertUserAccountAccessByRecency({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_new",
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: new Date("2026-03-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { consentId: "c_new" },
      })
    );
    expect(result).toBe(updated);
  });

  it("keeps existing when both timestamps are null", async () => {
    const existing = buildAccess({
      consentId: "c_old",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: null,
    });
    prisma.userAccountAccess.findUnique.mockResolvedValue(existing);

    const result = await upsertUserAccountAccessByRecency({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_new",
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: null,
      stage: "test",
    });

    expect(prisma.userAccountAccess.update).not.toHaveBeenCalled();
    expect(result).toBe(existing);
  });

  it("prefers AUTHORISED incoming consent over non-authorised existing, even when older", async () => {
    const existing = buildAccess({
      consentId: "c_rejected",
      consentStatus: ConsentStatus.REJECTED,
      statusUpdateDateTime: new Date("2026-03-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.findUnique.mockResolvedValue(existing);

    const updated = buildAccess({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_authorised",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-01-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.update.mockResolvedValue(updated);

    const result = await upsertUserAccountAccessByRecency({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_authorised",
      consentStatus: ConsentStatus.AUTHORISED,
      consentStatusUpdatedAt: new Date("2026-01-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.update).toHaveBeenCalled();
    expect(result).toBe(updated);
  });

  it("keeps existing AUTHORISED consent when incoming is non-authorised, even when newer", async () => {
    const existing = buildAccess({
      consentId: "c_authorised",
      consentStatus: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: new Date("2026-02-01T00:00:00.000Z"),
    });
    prisma.userAccountAccess.findUnique.mockResolvedValue(existing);

    const result = await upsertUserAccountAccessByRecency({
      userId: existing.userId,
      accountId: existing.accountId,
      accountDbId: "account-db-1",
      consentId: "c_rejected",
      consentStatus: ConsentStatus.REJECTED,
      consentStatusUpdatedAt: new Date("2026-03-01T00:00:00.000Z"),
      stage: "test",
    });

    expect(prisma.userAccountAccess.update).not.toHaveBeenCalled();
    expect(result).toBe(existing);
  });
});

describe("resolveUserAccountAccessByClerkId", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns null user and access when the clerk user does not exist", async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    const result = await resolveUserAccountAccessByClerkId(
      "clerk-missing",
      "a1"
    );

    expect(result).toEqual({ user: null, accountAccess: null });
    expect(prisma.userAccountAccess.findUnique).not.toHaveBeenCalled();
  });

  it("returns the user and null access when no account link exists", async () => {
    prisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    prisma.userAccountAccess.findUnique.mockResolvedValue(null);

    const result = await resolveUserAccountAccessByClerkId("clerk-1", "a1");

    expect(result).toEqual({
      user: { id: "user-1" },
      accountAccess: null,
    });
  });

  it("returns the user and null access when the linked consent is not authorised", async () => {
    prisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    prisma.userAccountAccess.findUnique.mockResolvedValue(
      buildAccess({
        consentId: "c-rejected",
        consentStatus: ConsentStatus.REJECTED,
      })
    );

    const result = await resolveUserAccountAccessByClerkId("clerk-1", "a1");

    expect(result).toEqual({
      user: { id: "user-1" },
      accountAccess: null,
    });
  });
});
