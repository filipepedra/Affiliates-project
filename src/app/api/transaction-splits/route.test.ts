/** @jest-environment node */

import { GET, POST } from "./route";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.setTimeout(20000);

type SeedContext = {
  userId: string;
  clerkId: string;
  groupId: string;
  transactionId: string;
  participantUserId: string;
};

const seedContext: SeedContext = {
  userId: "",
  clerkId: "",
  groupId: "",
  transactionId: "",
  participantUserId: "",
};

describe("POST /api/transaction-splits", () => {
  beforeAll(async () => {
    seedContext.clerkId = `clerk_test_${Date.now()}`;
    const participantClerkId = `clerk_test_participant_${Date.now()}`;

    const [user, participant] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.clerkId,
          email: `split-owner-${Date.now()}@example.com`,
          cpf: `000000000${Math.floor(Math.random() * 1000)}`,
          name: "Split Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: participantClerkId,
          email: `split-participant-${Date.now()}@example.com`,
          cpf: `111111111${Math.floor(Math.random() * 1000)}`,
          name: "Split Participant",
        },
      }),
    ]);

    seedContext.userId = user.id;
    seedContext.participantUserId = participant.id;

    const group = await prisma.group.create({
      data: {
        name: "Grupo Teste",
        icon: "GP",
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
    const transactionDate = new Date("2025-12-10T00:00:00Z");
    const transactionDateTime = new Date("2025-12-10T12:00:00Z");

    const transaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-${Date.now()}`,
        transactionName: "Compra de teste",
        amount: 120.5,
        brazilianAmount: 120.5,
        currency: "BRL",
        transactionDate,
        transactionDateTime,
        creditDebitType: "DEBITO",
        userId: user.id,
        monthYear: "2025-12",
        dayOfWeek: 3,
        amountAbs: 120.5,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    seedContext.transactionId = transaction.id;

    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.clerkId });
  });

  afterAll(async () => {
    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.participantUserId] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { unifiedTransactionId: seedContext.transactionId },
    });
    await prisma.groupMember.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.group.deleteMany({
      where: { id: seedContext.groupId },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: seedContext.transactionId },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [seedContext.userId, seedContext.participantUserId] },
      },
    });
  });

  it("creates a split with default weights", async () => {
    const request = new NextRequest("http://localhost/api/transaction-splits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        unifiedTransactionId: seedContext.transactionId,
        groupId: seedContext.groupId,
        useDefaultWeights: true,
        participants: [
          { userId: seedContext.userId },
          { userId: seedContext.participantUserId },
        ],
      }),
    });

    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(201);
    expect(payload.success).toBe(true);
    expect(payload.data.participants).toHaveLength(2);

    const totalShareBps = payload.data.participants.reduce(
      (sum: number, participant: { shareBps: number }) =>
        sum + participant.shareBps,
      0
    );
    expect(totalShareBps).toBe(10000);

    const dbSplit = await prisma.transactionSplit.findFirst({
      where: { unifiedTransactionId: seedContext.transactionId },
      include: { participants: true },
    });

    expect(dbSplit).not.toBeNull();
    expect(dbSplit?.participants).toHaveLength(2);

    await prisma.transactionSplit.update({
      where: { id: payload.data.id },
      data: { voidedAt: new Date() },
    });
  });

  it("filters out voided splits in GET", async () => {
    const requestCreate = new Request(
      "http://localhost/api/transaction-splits",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unifiedTransactionId: seedContext.transactionId,
          groupId: seedContext.groupId,
          useDefaultWeights: true,
          participants: [
            { userId: seedContext.userId },
            { userId: seedContext.participantUserId },
          ],
        }),
      }
    );

    const createResponse = await POST(requestCreate);
    if (!createResponse) throw new Error("No response from POST");
    const createPayload = await createResponse.json();
    expect(createResponse.status).toBe(201);

    await prisma.transactionSplit.update({
      where: { id: createPayload.data.id },
      data: { voidedAt: new Date() },
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(0);
  });

  it("orders splits by transactionDateTime descending", async () => {
    const tx1 = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-order-1-${Date.now()}`,
        transactionName: "Transaction 1",
        amount: 50.0,
        brazilianAmount: 50.0,
        currency: "BRL",
        transactionDate: new Date("2025-12-15T00:00:00Z"),
        transactionDateTime: new Date("2025-12-15T10:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2025-12",
        dayOfWeek: 1,
        amountAbs: 50.0,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    const tx2 = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-order-2-${Date.now()}`,
        transactionName: "Transaction 2",
        amount: 75.0,
        brazilianAmount: 75.0,
        currency: "BRL",
        transactionDate: new Date("2025-12-20T00:00:00Z"),
        transactionDateTime: new Date("2025-12-20T14:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2025-12",
        dayOfWeek: 5,
        amountAbs: 75.0,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    const tx3 = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-order-3-${Date.now()}`,
        transactionName: "Transaction 3",
        amount: 100.0,
        brazilianAmount: 100.0,
        currency: "BRL",
        transactionDate: new Date("2025-12-10T00:00:00Z"),
        transactionDateTime: new Date("2025-12-10T08:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2025-12",
        dayOfWeek: 2,
        amountAbs: 100.0,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    await prisma.$transaction([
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
                shareAmountCents: 2500,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 2500,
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
          createdByUserId: seedContext.userId,
          participants: {
            create: [
              {
                userId: seedContext.userId,
                shareBps: 5000,
                shareAmountCents: 3750,
              },
              {
                userId: seedContext.participantUserId,
                shareBps: 5000,
                shareAmountCents: 3750,
              },
            ],
          },
        },
      }),
    ]);

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(3);

    expect(payload.data[0].unifiedTransactionId).toBe(tx2.id);
    expect(payload.data[1].unifiedTransactionId).toBe(tx1.id);
    expect(payload.data[2].unifiedTransactionId).toBe(tx3.id);

    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        transactionSplit: {
          groupId: seedContext.groupId,
          unifiedTransactionId: { in: [tx1.id, tx2.id, tx3.id] },
        },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: {
        groupId: seedContext.groupId,
        unifiedTransactionId: { in: [tx1.id, tx2.id, tx3.id] },
      },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: { in: [tx1.id, tx2.id, tx3.id] } },
    });
  });
});
