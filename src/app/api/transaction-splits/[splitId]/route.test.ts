/** @jest-environment node */

import { DELETE } from "./route";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { describeIfDb } from "@/test/db-test-helpers";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
jest.setTimeout(20000);

type SeedContext = {
  userId: string;
  participantUserId: string;
  clerkId: string;
  groupId: string;
};

async function createUnifiedTransaction({
  userId,
  transactionName,
  transactionDateTime,
  amount,
}: {
  userId: string;
  transactionName: string;
  transactionDateTime: Date;
  amount: number;
}) {
  return prisma.unifiedTransactions.create({
    data: {
      sourceType: "TEST",
      transactionId: `tx-delete-checkpoint-${Date.now()}-${Math.random()}`,
      transactionName,
      amount,
      brazilianAmount: amount,
      currency: "BRL",
      transactionDate: new Date(transactionDateTime),
      transactionDateTime,
      creditDebitType: "DEBITO",
      userId,
      monthYear: "2026-01",
      dayOfWeek: 2,
      amountAbs: amount,
      isInstallment: false,
      isBillPayment: false,
      isInvestment: false,
    },
  });
}

describeIfDb("DELETE /api/transaction-splits/[splitId]", () => {
  const seedContext: SeedContext = {
    userId: "",
    participantUserId: "",
    clerkId: "",
    groupId: "",
  };

  beforeAll(async () => {
    seedContext.clerkId = `clerk-delete-${Date.now()}`;
    const participantClerkId = `clerk-delete-participant-${Date.now()}`;

    const [user, participant] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.clerkId,
          email: `split-delete-owner-${Date.now()}@example.com`,
          cpf: `222222222${Math.floor(Math.random() * 1000)}`,
          name: "Split Delete Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: participantClerkId,
          email: `split-delete-participant-${Date.now()}@example.com`,
          cpf: `333333333${Math.floor(Math.random() * 1000)}`,
          name: "Split Delete Participant",
        },
      }),
    ]);

    seedContext.userId = user.id;
    seedContext.participantUserId = participant.id;

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo Delete",
        icon: "GD",
        createdByUserId: user.id,
        members: {
          create: [
            {
              userId: user.id,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: participant.id,
              role: "MEMBER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          ],
        },
      },
    });

    seedContext.groupId = group.id;
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.clerkId });
  });

  afterAll(async () => {
    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.participantUserId] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitBalanceCheckpoint.deleteMany();
    await prisma.unifiedTransactions.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.participantUserId] },
        transactionId: { startsWith: "tx-delete-checkpoint-" },
      },
    });
    await prisma.splitGroupMember.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitGroup.deleteMany({
      where: { id: seedContext.groupId },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [seedContext.userId, seedContext.participantUserId] },
      },
    });
  });

  it("creates a checkpoint after DELETE when the open window reaches zero", async () => {
    const [tx1, tx2, tx3] = await Promise.all([
      createUnifiedTransaction({
        userId: seedContext.userId,
        transactionName: "Delete checkpoint split 1",
        transactionDateTime: new Date("2026-01-20T10:00:00Z"),
        amount: 100,
      }),
      createUnifiedTransaction({
        userId: seedContext.participantUserId,
        transactionName: "Delete checkpoint split 2",
        transactionDateTime: new Date("2026-01-21T10:00:00Z"),
        amount: 100,
      }),
      createUnifiedTransaction({
        userId: seedContext.userId,
        transactionName: "Delete checkpoint split 3",
        transactionDateTime: new Date("2026-01-22T10:00:00Z"),
        amount: 40,
      }),
    ]);

    const [split1, split2, split3] = await Promise.all([
      prisma.transactionSplit.create({
        data: {
          unifiedTransactionId: tx1.id,
          groupId: seedContext.groupId,
          createdByUserId: seedContext.userId,
          participants: {
            create: [
              {
                userId: seedContext.userId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
            ],
          },
        },
      }),
      prisma.transactionSplit.create({
        data: {
          unifiedTransactionId: tx2.id,
          groupId: seedContext.groupId,
          createdByUserId: seedContext.participantUserId,
          participants: {
            create: [
              {
                userId: seedContext.userId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
            ],
          },
        },
      }),
      prisma.transactionSplit.create({
        data: {
          unifiedTransactionId: tx3.id,
          groupId: seedContext.groupId,
          createdByUserId: seedContext.userId,
          participants: {
            create: [
              {
                userId: seedContext.userId,
                shareBps: 5000,
                shareAmountCents: 2000,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 2000,
              },
            ],
          },
        },
      }),
    ]);

    const response = await DELETE(new Request("http://localhost"), {
      params: { splitId: split3.id },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);

    const checkpoints = await prisma.splitBalanceCheckpoint.findMany({
      where: { groupId: seedContext.groupId },
    });
    expect(checkpoints).toHaveLength(1);

    await prisma.transactionSplitParticipant.deleteMany({
      where: { transactionSplitId: { in: [split1.id, split2.id, split3.id] } },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: { in: [split1.id, split2.id, split3.id] } },
    });
    await prisma.splitBalanceCheckpoint.deleteMany();
    await prisma.unifiedTransactions.deleteMany({
      where: { id: { in: [tx1.id, tx2.id, tx3.id] } },
    });
  });

  it("blocks deleting a split that is already in the settled checkpoint history", async () => {
    const [tx1, tx2] = await Promise.all([
      createUnifiedTransaction({
        userId: seedContext.userId,
        transactionName: "Historical split 1",
        transactionDateTime: new Date("2026-01-20T10:00:00Z"),
        amount: 100,
      }),
      createUnifiedTransaction({
        userId: seedContext.participantUserId,
        transactionName: "Historical split 2",
        transactionDateTime: new Date("2026-01-21T10:00:00Z"),
        amount: 100,
      }),
    ]);

    const [historicalSplit1, historicalSplit2] = await Promise.all([
      prisma.transactionSplit.create({
        data: {
          unifiedTransactionId: tx1.id,
          groupId: seedContext.groupId,
          createdByUserId: seedContext.userId,
          participants: {
            create: [
              {
                userId: seedContext.userId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
            ],
          },
        },
      }),
      prisma.transactionSplit.create({
        data: {
          unifiedTransactionId: tx2.id,
          groupId: seedContext.groupId,
          createdByUserId: seedContext.participantUserId,
          participants: {
            create: [
              {
                userId: seedContext.userId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 5000,
              },
            ],
          },
        },
      }),
    ]);

    await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seedContext.groupId,
        createdAt: new Date(Date.now() + 60_000),
      },
    });

    const response = await DELETE(new Request("http://localhost"), {
      params: { splitId: historicalSplit1.id },
    });
    if (!response) throw new Error("No response from DELETE");
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe(EXPENSE_SPLIT_ERROR_CODES.forbidden);
    expect(payload.error).toBe("Não é possível desfazer um item já acertado.");

    const preservedSplit = await prisma.transactionSplit.findUnique({
      where: { id: historicalSplit1.id },
      select: { voidedAt: true },
    });
    expect(preservedSplit?.voidedAt).toBeNull();

    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        transactionSplitId: { in: [historicalSplit1.id, historicalSplit2.id] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: { in: [historicalSplit1.id, historicalSplit2.id] } },
    });
    await prisma.splitBalanceCheckpoint.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: { in: [tx1.id, tx2.id] } },
    });
  });
});
