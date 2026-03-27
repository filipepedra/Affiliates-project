/** @jest-environment node */

import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { describeIfDb } from "@/test/db-test-helpers";
import { DELETE } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.setTimeout(30000);

type SeedContext = {
  ownerUserId: string;
  memberUserId: string;
  outsiderUserId: string;
  ownerClerkId: string;
  memberClerkId: string;
  outsiderClerkId: string;
  groupId: string;
};

describeIfDb("DELETE /api/split-settlements/[settlementId]", () => {
  const seed: SeedContext = {
    ownerUserId: "",
    memberUserId: "",
    outsiderUserId: "",
    ownerClerkId: "",
    memberClerkId: "",
    outsiderClerkId: "",
    groupId: "",
  };

  beforeAll(async () => {
    seed.ownerClerkId = `clerk-settlement-delete-owner-${Date.now()}`;
    seed.memberClerkId = `clerk-settlement-delete-member-${Date.now()}`;
    seed.outsiderClerkId = `clerk-settlement-delete-outsider-${Date.now()}`;

    const [owner, member, outsider] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seed.ownerClerkId,
          email: `settlement-delete-owner-${Date.now()}@example.com`,
          cpf: String(Date.now() % 100000000000)
            .padStart(11, "0")
            .slice(-11),
          name: "Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seed.memberClerkId,
          email: `settlement-delete-member-${Date.now()}@example.com`,
          cpf: String((Date.now() + 1) % 100000000000)
            .padStart(11, "0")
            .slice(-11),
          name: "Member",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seed.outsiderClerkId,
          email: `settlement-delete-outsider-${Date.now()}@example.com`,
          cpf: String((Date.now() + 2) % 100000000000)
            .padStart(11, "0")
            .slice(-11),
          name: "Outsider",
        },
      }),
    ]);

    seed.ownerUserId = owner.id;
    seed.memberUserId = member.id;
    seed.outsiderUserId = outsider.id;

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo Settlement Delete",
        icon: "home",
        createdByUserId: owner.id,
        members: {
          create: [
            {
              userId: owner.id,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: member.id,
              role: "MEMBER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          ],
        },
      },
    });
    seed.groupId = group.id;

    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
  });

  afterAll(async () => {
    await prisma.splitSettlement.deleteMany({
      where: { groupId: seed.groupId },
    });
    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        userId: { in: [seed.ownerUserId, seed.memberUserId] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { groupId: seed.groupId },
    });
    await prisma.splitBalanceCheckpoint.deleteMany({
      where: { groupId: seed.groupId },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        userId: { in: [seed.ownerUserId, seed.memberUserId] },
        transactionId: { startsWith: "tx-settlement-delete-" },
      },
    });
    await prisma.splitGroupMember.deleteMany({
      where: { groupId: seed.groupId },
    });
    await prisma.splitGroup.deleteMany({
      where: { id: seed.groupId },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [seed.ownerUserId, seed.memberUserId, seed.outsiderUserId] },
      },
    });
  });

  async function createSettlement() {
    const tx = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-settlement-delete-${Date.now()}-${Math.random()}`,
        transactionName: "PIX para Member",
        amount: 100,
        brazilianAmount: 100,
        currency: "BRL",
        transactionDate: new Date("2026-03-20T00:00:00.000Z"),
        transactionDateTime: new Date("2026-03-20T12:00:00.000Z"),
        creditDebitType: "DEBITO",
        userId: seed.ownerUserId,
        monthYear: "2026-03",
        dayOfWeek: 5,
        amountAbs: 100,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
        transactionType: "PIX",
      },
    });

    const settlement = await prisma.splitSettlement.create({
      data: {
        groupId: seed.groupId,
        unifiedTransactionId: tx.id,
        createdByUserId: seed.ownerUserId,
        payerUserId: seed.ownerUserId,
        recipientUserId: seed.memberUserId,
        amountCents: 10000,
      },
    });

    return { txId: tx.id, settlementId: settlement.id };
  }

  it("removes an active settlement", async () => {
    const { txId, settlementId } = await createSettlement();

    const response = await DELETE(new Request("http://localhost"), {
      params: { settlementId },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.id).toBe(settlementId);
    expect(payload.data.groupId).toBe(seed.groupId);

    const deleted = await prisma.splitSettlement.findUnique({
      where: { id: settlementId },
    });
    expect(deleted).toBeNull();

    await prisma.unifiedTransactions.delete({ where: { id: txId } });
  });

  it("allows removing a settlement from settled checkpoint history", async () => {
    const { txId, settlementId } = await createSettlement();

    await prisma.splitBalanceCheckpoint.create({
      data: { groupId: seed.groupId },
    });

    const response = await DELETE(new Request("http://localhost"), {
      params: { settlementId },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    const remainingCheckpoints = await prisma.splitBalanceCheckpoint.findMany({
      where: { groupId: seed.groupId },
    });
    expect(remainingCheckpoints).toHaveLength(0);

    await prisma.splitSettlement.deleteMany({
      where: { id: settlementId },
    });
    await prisma.unifiedTransactions.delete({ where: { id: txId } });
    await prisma.splitBalanceCheckpoint.deleteMany({
      where: { groupId: seed.groupId },
    });
  });

  it("returns 403 when an active MEMBER tries to delete another user's settlement", async () => {
    const { txId, settlementId } = await createSettlement();
    (auth as jest.Mock).mockResolvedValueOnce({ userId: seed.memberClerkId });

    const response = await DELETE(new Request("http://localhost"), {
      params: { settlementId },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);

    const stillExists = await prisma.splitSettlement.findUnique({
      where: { id: settlementId },
    });
    expect(stillExists).not.toBeNull();

    await prisma.splitSettlement.delete({ where: { id: settlementId } });
    await prisma.unifiedTransactions.delete({ where: { id: txId } });
  });

  it("returns 404 when settlement does not exist", async () => {
    const response = await DELETE(new Request("http://localhost"), {
      params: { settlementId: "missing-settlement-id" },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.success).toBe(false);
  });

  it("returns 404 when requester is not an active member of the settlement group", async () => {
    const { txId, settlementId } = await createSettlement();
    (auth as jest.Mock).mockResolvedValueOnce({ userId: seed.outsiderClerkId });

    const response = await DELETE(new Request("http://localhost"), {
      params: { settlementId },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.success).toBe(false);

    await prisma.splitSettlement.delete({ where: { id: settlementId } });
    await prisma.unifiedTransactions.delete({ where: { id: txId } });
  });
});
