/** @jest-environment node */

import { GET, POST } from "./route";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { describeIfDb } from "@/test/db-test-helpers";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";
import { MANUAL_TRANSACTION_MAX_AMOUNT } from "@/lib/validations/manual-transactions";
import * as transactionSplits from "@/lib/transaction-splits";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

const DB_TEST_TIMEOUT_MS = process.env.RUN_DB_TESTS === "true" ? 120000 : 20000;

jest.setTimeout(DB_TEST_TIMEOUT_MS);

let cpfSequence = 0;
function nextUniqueCpf() {
  cpfSequence += 1;
  const seed = `${Date.now()}${cpfSequence}`;
  return seed.slice(-11);
}

type SeedContext = {
  userId: string;
  clerkId: string;
  groupId: string;
  transactionId: string;
  participantUserId: string;
};

async function createTransactionWithSplit({
  userId,
  participantUserId,
  groupId,
  transactionName,
  transactionDateTime,
  amount = 50,
  participantShareAmountsCents,
  creditDebitType = "DEBITO",
}: {
  userId: string;
  participantUserId: string;
  groupId: string;
  transactionName: string;
  transactionDateTime: Date;
  amount?: number;
  participantShareAmountsCents?: [number, number];
  creditDebitType?: "DEBITO" | "CREDITO" | null;
}) {
  const totalAmount = amount;
  const shareAmounts = participantShareAmountsCents ?? [
    Math.round((totalAmount * 100) / 2),
    Math.round((totalAmount * 100) / 2),
  ];
  const transaction = await prisma.unifiedTransactions.create({
    data: {
      sourceType: "TEST",
      transactionId: `tx-${Date.now()}-${Math.random()}`,
      transactionName,
      amount: totalAmount,
      brazilianAmount: totalAmount,
      currency: "BRL",
      transactionDate: new Date(transactionDateTime),
      transactionDateTime,
      creditDebitType: creditDebitType ?? "DEBITO",
      userId,
      monthYear: "2025-12",
      dayOfWeek: 1,
      amountAbs: 50.0,
      isInstallment: false,
      isBillPayment: false,
      isInvestment: false,
    },
  });

  const split = await prisma.transactionSplit.create({
    data: {
      unifiedTransactionId: transaction.id,
      groupId,
      createdByUserId: userId,
      participants: {
        create: [
          {
            userId,
            shareBps: 5000,
            shareAmountCents: shareAmounts[0],
          },
          {
            userId: participantUserId,
            shareBps: 5000,
            shareAmountCents: shareAmounts[1],
          },
        ],
      },
    },
  });

  return { transaction, split };
}

async function cleanupTransactionWithSplitItems(
  items: Array<{
    transaction: { id: string };
    split: { id: string };
  }>
) {
  const splitIds = items.map(item => item.split.id);
  const transactionIds = items.map(item => item.transaction.id);

  await prisma.transactionSplitParticipant.deleteMany({
    where: {
      transactionSplitId: { in: splitIds },
    },
  });
  await prisma.transactionSplit.deleteMany({
    where: {
      id: { in: splitIds },
    },
  });
  await prisma.unifiedTransactions.deleteMany({
    where: {
      id: { in: transactionIds },
    },
  });
}

const seedContext: SeedContext = {
  userId: "",
  clerkId: "",
  groupId: "",
  transactionId: "",
  participantUserId: "",
};
let forceTransactionSplitCreateFailure = false;
let transactionSpy: jest.SpyInstance | null = null;

describeIfDb("POST /api/transaction-splits", () => {
  beforeAll(async () => {
    const originalTransaction = prisma.$transaction.bind(prisma) as unknown as (
      ...args: unknown[]
    ) => Promise<unknown>;
    transactionSpy = jest
      .spyOn(prisma, "$transaction")
      .mockImplementation(async (input: unknown, ...args: unknown[]) => {
        if (typeof input !== "function") {
          return originalTransaction(input, ...args);
        }

        return originalTransaction(
          async (tx: unknown) => {
            const txObject = tx as Record<string, unknown>;
            const txProxy = new Proxy(txObject, {
              get(target, property, receiver) {
                if (property !== "transactionSplit") {
                  return Reflect.get(target, property, receiver);
                }

                return new Proxy(txObject.transactionSplit as object, {
                  get(splitTarget, splitProperty, splitReceiver) {
                    if (splitProperty !== "create") {
                      return Reflect.get(
                        splitTarget,
                        splitProperty,
                        splitReceiver
                      );
                    }

                    return async (...createArgs: unknown[]) => {
                      if (forceTransactionSplitCreateFailure) {
                        throw new Error(
                          "Forced transaction split create failure"
                        );
                      }

                      return (
                        splitTarget as {
                          create: (...args: unknown[]) => unknown;
                        }
                      ).create(...createArgs);
                    };
                  },
                });
              },
            });

            return input(txProxy);
          },
          ...args
        );
      });

    seedContext.clerkId = `clerk_test_${Date.now()}`;
    const participantClerkId = `clerk_test_participant_${Date.now()}`;

    const [user, participant] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.clerkId,
          email: `split-owner-${Date.now()}@example.com`,
          cpf: nextUniqueCpf(),
          name: "Split Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: participantClerkId,
          email: `split-participant-${Date.now()}@example.com`,
          cpf: nextUniqueCpf(),
          name: "Split Participant",
        },
      }),
    ]);

    seedContext.userId = user.id;
    seedContext.participantUserId = participant.id;

    const group = await prisma.splitGroup.create({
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
    transactionSpy?.mockRestore();
    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.participantUserId] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitGroupMember.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitBalanceCheckpoint.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitGroup.deleteMany({
      where: { id: seedContext.groupId },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.participantUserId] },
        sourceType: { in: ["TEST", "manual"] },
      },
    });
    await prisma.manualTransaction.deleteMany({
      where: { userId: seedContext.userId },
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

  it("persists exact equal cents for a 3-way default-weight split", async () => {
    const thirdParticipant = await prisma.user.create({
      data: {
        clerkId: `clerk_test_participant_extra_${Date.now()}`,
        email: `split-participant-extra-${Date.now()}@example.com`,
        cpf: nextUniqueCpf(),
        name: "Split Participant 3",
      },
    });

    const transaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-three-way-${Date.now()}-${Math.random()}`,
        transactionName: "Compra exata entre 3",
        amount: 42.66,
        brazilianAmount: 42.66,
        currency: "BRL",
        transactionDate: new Date("2026-01-12T00:00:00Z"),
        transactionDateTime: new Date("2026-01-12T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 42.66,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    await prisma.splitGroupMember.create({
      data: {
        groupId: seedContext.groupId,
        userId: thirdParticipant.id,
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: transaction.id,
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            participants: [
              { userId: thirdParticipant.id },
              { userId: seedContext.participantUserId },
              { userId: seedContext.userId },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();
      const expectedParticipants = [
        {
          userId: seedContext.userId,
          shareBps: 3334,
          shareAmountCents: 1422,
        },
        {
          userId: seedContext.participantUserId,
          shareBps: 3333,
          shareAmountCents: 1422,
        },
        {
          userId: thirdParticipant.id,
          shareBps: 3333,
          shareAmountCents: 1422,
        },
      ].sort((a, b) => a.userId.localeCompare(b.userId));

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(
        payload.data.participants.map(
          (participant: {
            userId: string;
            shareBps: number;
            shareAmountCents: number;
          }) => ({
            userId: participant.userId,
            shareBps: participant.shareBps,
            shareAmountCents: participant.shareAmountCents,
          })
        )
      ).toEqual(expectedParticipants);

      const dbSplit = await prisma.transactionSplit.findUnique({
        where: { id: payload.data.id },
        include: {
          participants: {
            orderBy: { userId: "asc" },
          },
        },
      });

      expect(
        dbSplit?.participants.map(participant => participant.shareAmountCents)
      ).toEqual([1422, 1422, 1422]);
      expect(
        dbSplit?.participants.reduce(
          (sum, participant) => sum + participant.shareAmountCents,
          0
        )
      ).toBe(4266);
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: transaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: transaction.id },
      });
      await prisma.splitGroupMember.deleteMany({
        where: {
          groupId: seedContext.groupId,
          userId: thirdParticipant.id,
        },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: transaction.id },
      });
      await prisma.user.deleteMany({
        where: { id: thirdParticipant.id },
      });
    }
  });

  it("keeps share amounts aligned after filtering zero-bps default-weight participants", async () => {
    const transaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-zero-bps-default-${Date.now()}-${Math.random()}`,
        transactionName: "Compra com peso desbalanceado",
        amount: 42.66,
        brazilianAmount: 42.66,
        currency: "BRL",
        transactionDate: new Date("2026-01-13T00:00:00Z"),
        transactionDateTime: new Date("2026-01-13T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 2,
        amountAbs: 42.66,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    await prisma.splitGroupMember.update({
      where: {
        groupId_userId: {
          groupId: seedContext.groupId,
          userId: seedContext.userId,
        },
      },
      data: { defaultWeight: 1 },
    });

    await prisma.splitGroupMember.update({
      where: {
        groupId_userId: {
          groupId: seedContext.groupId,
          userId: seedContext.participantUserId,
        },
      },
      data: { defaultWeight: 20000 },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: transaction.id,
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            participants: [
              { userId: seedContext.userId },
              { userId: seedContext.participantUserId },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.participants).toHaveLength(1);
      expect(payload.data.participants[0]).toMatchObject({
        userId: seedContext.participantUserId,
        shareBps: 10000,
        shareAmountCents: 4266,
      });

      const dbSplit = await prisma.transactionSplit.findUnique({
        where: { id: payload.data.id },
        include: { participants: true },
      });

      expect(dbSplit?.participants).toHaveLength(1);
      expect(dbSplit?.participants[0]).toMatchObject({
        userId: seedContext.participantUserId,
        shareBps: 10000,
        shareAmountCents: 4266,
      });
      expect(
        dbSplit?.participants.reduce(
          (sum, participant) => sum + participant.shareAmountCents,
          0
        )
      ).toBe(4266);
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: transaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: transaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: transaction.id },
      });
      await prisma.splitGroupMember.update({
        where: {
          groupId_userId: {
            groupId: seedContext.groupId,
            userId: seedContext.userId,
          },
        },
        data: { defaultWeight: 1 },
      });
      await prisma.splitGroupMember.update({
        where: {
          groupId_userId: {
            groupId: seedContext.groupId,
            userId: seedContext.participantUserId,
          },
        },
        data: { defaultWeight: 1 },
      });
    }
  });

  it("returns 500 and captures sentry when share amount invariant fails before persistence", async () => {
    const captureExceptionMock = jest.mocked(Sentry.captureException);
    const calculateShareAmountsSpy = jest
      .spyOn(transactionSplits, "calculateShareAmounts")
      .mockReturnValue([100, 100]);
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {
        return;
      });

    const invariantTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-invariant-${Date.now()}-${Math.random()}`,
        transactionName: "Compra invariante",
        amount: 120.5,
        brazilianAmount: 120.5,
        currency: "BRL",
        transactionDate: new Date("2026-01-14T00:00:00Z"),
        transactionDateTime: new Date("2026-01-14T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 3,
        amountAbs: 120.5,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    captureExceptionMock.mockClear();
    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: invariantTransaction.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(500);
      expect(payload.success).toBe(false);
      expect(payload.error).toBe("Não foi possível criar divisão");
      expect(captureExceptionMock).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: expect.objectContaining({
            action: "transaction_splits_create",
          }),
          extra: expect.objectContaining({
            participantCount: 2,
            totalCentsBucket: ">10000",
            shareAmountTotalBucket: "100-10000",
          }),
        })
      );
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "[transaction-splits][post] share amount invariant failed",
        expect.objectContaining({
          participantCount: 2,
          totalCentsBucket: ">10000",
          shareAmountTotalBucket: "100-10000",
        })
      );

      const splitCount = await prisma.transactionSplit.count({
        where: { unifiedTransactionId: invariantTransaction.id },
      });
      expect(splitCount).toBe(0);
    } finally {
      calculateShareAmountsSpy.mockRestore();
      consoleErrorSpy.mockRestore();
      await prisma.unifiedTransactions.deleteMany({
        where: { id: invariantTransaction.id },
      });
    }
  });

  it("creates a credit split with default weights", async () => {
    const creditTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-credit-default-${Date.now()}-${Math.random()}`,
        transactionName: "Receita elegível",
        amount: 142.75,
        brazilianAmount: 142.75,
        currency: "BRL",
        transactionDate: new Date("2026-01-10T00:00:00Z"),
        transactionDateTime: new Date("2026-01-10T12:00:00Z"),
        creditDebitType: "CREDITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 6,
        amountAbs: 142.75,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: creditTransaction.id,
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            participants: [
              { userId: seedContext.userId },
              { userId: seedContext.participantUserId },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.unifiedTransactionId).toBe(creditTransaction.id);
      expect(payload.data.participants).toHaveLength(2);
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: creditTransaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: creditTransaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: creditTransaction.id },
      });
    }
  });

  it("creates a debit split with one non-payer participant at 100%", async () => {
    const transaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-single-positive-${Date.now()}`,
        transactionName: "Compra com 1 participante",
        amount: 88.4,
        brazilianAmount: 88.4,
        currency: "BRL",
        transactionDate: new Date("2026-01-11T00:00:00Z"),
        transactionDateTime: new Date("2026-01-11T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 88.4,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: transaction.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 0 },
              { userId: seedContext.participantUserId, shareBps: 10000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.participants).toHaveLength(1);
      expect(payload.data.participants[0]).toMatchObject({
        userId: seedContext.participantUserId,
        shareBps: 10000,
      });

      const split = await prisma.transactionSplit.findUnique({
        where: { id: payload.data.id },
        include: { participants: true },
      });
      expect(split?.participants).toHaveLength(1);
      expect(split?.participants[0]).toMatchObject({
        userId: seedContext.participantUserId,
        shareBps: 10000,
      });
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplit: { unifiedTransactionId: transaction.id } },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: transaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: transaction.id },
      });
    }
  });

  it("creates a debit split with one non-payer participant using default weights", async () => {
    const transaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-single-default-${Date.now()}`,
        transactionName: "Compra com 1 participante padrão",
        amount: 58.1,
        brazilianAmount: 58.1,
        currency: "BRL",
        transactionDate: new Date("2026-01-11T00:00:00Z"),
        transactionDateTime: new Date("2026-01-11T13:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 58.1,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: transaction.id,
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            participants: [{ userId: seedContext.participantUserId }],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.participants).toHaveLength(1);
      expect(payload.data.participants[0]).toMatchObject({
        userId: seedContext.participantUserId,
        shareBps: 10000,
      });
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplit: { unifiedTransactionId: transaction.id } },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: transaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: transaction.id },
      });
    }
  });

  it("creates a manual transaction split atomically from embedded manual payload", async () => {
    let splitId: string | undefined;
    let manualRecordId: string | undefined;
    let unifiedProjectionId: string | undefined;

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            groupId: seedContext.groupId,
            manualTransaction: {
              type: "expense",
              amount: 42.5,
              dateTime: "2025-12-09T03:00:00.000Z",
              description: "  Café manual do grupo  ",
              category: "Compras",
            },
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();
      splitId = payload.data.id;

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.unifiedTransaction).toMatchObject({
        sourceType: "manual",
        transactionName: "Café manual do grupo",
        creditDebitType: "DEBITO",
        amount: 42.5,
        brazilianAmount: 42.5,
      });

      const manualRecord = await prisma.manualTransaction.findFirst({
        where: {
          userId: seedContext.userId,
          description: "Café manual do grupo",
        },
      });
      manualRecordId = manualRecord?.id;
      expect(manualRecord).not.toBeNull();

      const unifiedProjection = await prisma.unifiedTransactions.findUnique({
        where: {
          userId_sourceType_transactionId: {
            userId: seedContext.userId,
            sourceType: "manual",
            transactionId: manualRecord!.id,
          },
        },
      });
      unifiedProjectionId = unifiedProjection?.id;
      expect(unifiedProjection?.id).toBe(payload.data.unifiedTransactionId);

      const split = await prisma.transactionSplit.findUnique({
        where: { id: payload.data.id },
        include: { participants: true },
      });
      expect(split?.unifiedTransactionId).toBe(unifiedProjection?.id);
      expect(split?.participants).toHaveLength(2);
    } finally {
      if (splitId) {
        await prisma.transactionSplitParticipant.deleteMany({
          where: { transactionSplitId: splitId },
        });
        await prisma.transactionSplit.deleteMany({ where: { id: splitId } });
      }
      if (unifiedProjectionId) {
        await prisma.unifiedTransactions.deleteMany({
          where: { id: unifiedProjectionId },
        });
      }
      if (manualRecordId) {
        await prisma.manualTransaction.deleteMany({
          where: { id: manualRecordId },
        });
      }
    }
  });

  it("creates a manual transaction split using default weights", async () => {
    let splitId: string | undefined;
    let manualRecordId: string | undefined;
    let unifiedProjectionId: string | undefined;

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            manualTransaction: {
              type: "expense",
              amount: 99.99,
              dateTime: "2025-12-09T03:00:00.000Z",
              description: "Manual com pesos padrão",
              category: "Compras",
            },
            participants: [
              { userId: seedContext.userId },
              { userId: seedContext.participantUserId },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();
      splitId = payload.data.id;
      unifiedProjectionId = payload.data.unifiedTransactionId;

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.participants).toHaveLength(2);
      expect(
        payload.data.participants.reduce(
          (sum: number, participant: { shareBps: number }) =>
            sum + participant.shareBps,
          0
        )
      ).toBe(10000);

      const manualRecord = await prisma.manualTransaction.findFirst({
        where: {
          userId: seedContext.userId,
          description: "Manual com pesos padrão",
        },
      });
      manualRecordId = manualRecord?.id;
      expect(manualRecord).not.toBeNull();
    } finally {
      if (splitId) {
        await prisma.transactionSplitParticipant.deleteMany({
          where: { transactionSplitId: splitId },
        });
        await prisma.transactionSplit.deleteMany({ where: { id: splitId } });
      }
      if (unifiedProjectionId) {
        await prisma.unifiedTransactions.deleteMany({
          where: { id: unifiedProjectionId },
        });
      }
      if (manualRecordId) {
        await prisma.manualTransaction.deleteMany({
          where: { id: manualRecordId },
        });
      }
    }
  });

  it("creates a manual debit split with one non-payer participant at 100%", async () => {
    let splitId: string | undefined;
    let manualRecordId: string | undefined;
    let unifiedProjectionId: string | undefined;

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            groupId: seedContext.groupId,
            manualTransaction: {
              type: "expense",
              amount: 27.5,
              dateTime: "2025-12-09T03:00:00.000Z",
              description: "Manual com 1 participante",
              category: "Compras",
            },
            participants: [
              { userId: seedContext.userId, shareBps: 0 },
              { userId: seedContext.participantUserId, shareBps: 10000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();
      splitId = payload.data.id;
      unifiedProjectionId = payload.data.unifiedTransactionId;

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.participants).toHaveLength(1);
      expect(payload.data.participants[0]).toMatchObject({
        userId: seedContext.participantUserId,
        shareBps: 10000,
      });

      const manualRecord = await prisma.manualTransaction.findFirst({
        where: {
          userId: seedContext.userId,
          description: "Manual com 1 participante",
        },
      });
      manualRecordId = manualRecord?.id;
      expect(manualRecord).not.toBeNull();

      const split = await prisma.transactionSplit.findUnique({
        where: { id: payload.data.id },
        include: { participants: true },
      });
      expect(split?.participants).toHaveLength(1);
    } finally {
      if (splitId) {
        await prisma.transactionSplitParticipant.deleteMany({
          where: { transactionSplitId: splitId },
        });
        await prisma.transactionSplit.deleteMany({ where: { id: splitId } });
      }
      if (unifiedProjectionId) {
        await prisma.unifiedTransactions.deleteMany({
          where: { id: unifiedProjectionId },
        });
      }
      if (manualRecordId) {
        await prisma.manualTransaction.deleteMany({
          where: { id: manualRecordId },
        });
      }
    }
  });

  it("rejects invalid embedded manual payload without persistence", async () => {
    const manualCountBefore = await prisma.manualTransaction.count({
      where: { userId: seedContext.userId },
    });
    const unifiedManualCountBefore = await prisma.unifiedTransactions.count({
      where: { userId: seedContext.userId, sourceType: "manual" },
    });

    const request = new NextRequest("http://localhost/api/transaction-splits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "manual",
        groupId: seedContext.groupId,
        manualTransaction: {
          type: "expense",
          amount: 0,
          dateTime: "2025-12-09T03:00:00.000Z",
          description: "Manual inválida",
          category: "Compras",
        },
        participants: [
          { userId: seedContext.userId, shareBps: 5000 },
          { userId: seedContext.participantUserId, shareBps: 5000 },
        ],
      }),
    });

    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error).toBe("Valor deve ser maior que zero");
    await expect(
      prisma.manualTransaction.count({
        where: { userId: seedContext.userId },
      })
    ).resolves.toBe(manualCountBefore);
    await expect(
      prisma.unifiedTransactions.count({
        where: { userId: seedContext.userId, sourceType: "manual" },
      })
    ).resolves.toBe(unifiedManualCountBefore);
  });

  it("rejects manual payloads above the max supported amount", async () => {
    const request = new NextRequest("http://localhost/api/transaction-splits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "manual",
        groupId: seedContext.groupId,
        manualTransaction: {
          type: "expense",
          amount: MANUAL_TRANSACTION_MAX_AMOUNT + 0.01,
          dateTime: "2025-12-09T03:00:00.000Z",
          description: "Manual inválida por valor",
          category: "Compras",
        },
        participants: [
          { userId: seedContext.userId, shareBps: 5000 },
          { userId: seedContext.participantUserId, shareBps: 5000 },
        ],
      }),
    });

    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error).toBe(
      "Valor excede o limite permitido para transações manuais"
    );
  });

  it("returns 403 when user is not an active group member", async () => {
    const outsiderClerkId = `clerk_test_outsider_${Date.now()}`;
    const outsider = await prisma.user.create({
      data: {
        clerkId: outsiderClerkId,
        email: `split-outsider-${Date.now()}@example.com`,
        cpf: nextUniqueCpf(),
        name: "Split Outsider",
      },
    });

    try {
      (auth as jest.Mock).mockResolvedValue({ userId: outsiderClerkId });
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            groupId: seedContext.groupId,
            manualTransaction: {
              type: "expense",
              amount: 21.3,
              dateTime: "2025-12-09T03:00:00.000Z",
              description: "Manual sem permissão",
              category: "Compras",
            },
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(403);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("FORBIDDEN");
      expect(payload.error).toBe("Sem permissão");
    } finally {
      (auth as jest.Mock).mockResolvedValue({ userId: seedContext.clerkId });
      await prisma.user.deleteMany({ where: { id: outsider.id } });
    }
  });

  it("returns 429 when the split rate limit is reached", async () => {
    const createdTransactionIds: string[] = [];
    const createdSplitIds: string[] = [];

    try {
      for (let index = 0; index < 20; index += 1) {
        const transaction = await prisma.unifiedTransactions.create({
          data: {
            sourceType: "TEST",
            transactionId: `tx-rate-limit-${Date.now()}-${index}-${Math.random()}`,
            transactionName: `Rate limit ${index + 1}`,
            amount: 10 + index,
            brazilianAmount: 10 + index,
            currency: "BRL",
            transactionDate: new Date("2026-01-10T00:00:00Z"),
            transactionDateTime: new Date("2026-01-10T12:00:00Z"),
            creditDebitType: "DEBITO",
            userId: seedContext.userId,
            monthYear: "2026-01",
            dayOfWeek: 6,
            amountAbs: 10 + index,
            isInstallment: false,
            isBillPayment: false,
            isInvestment: false,
          },
        });
        createdTransactionIds.push(transaction.id);

        const split = await prisma.transactionSplit.create({
          data: {
            unifiedTransactionId: transaction.id,
            groupId: seedContext.groupId,
            createdByUserId: seedContext.userId,
          },
        });
        createdSplitIds.push(split.id);
      }

      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: seedContext.transactionId,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(429);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("RATE_LIMIT");
      expect(payload.error).toContain("Limite de divisões atingido");
    } finally {
      if (createdSplitIds.length > 0) {
        await prisma.transactionSplitParticipant.deleteMany({
          where: {
            transactionSplitId: { in: createdSplitIds },
          },
        });
        await prisma.transactionSplit.deleteMany({
          where: { id: { in: createdSplitIds } },
        });
      }
      if (createdTransactionIds.length > 0) {
        await prisma.unifiedTransactions.deleteMany({
          where: { id: { in: createdTransactionIds } },
        });
      }
    }
  });

  it("rolls back manual transaction and unified projection when split creation fails", async () => {
    const manualCountBefore = await prisma.manualTransaction.count({
      where: { userId: seedContext.userId },
    });
    const unifiedManualCountBefore = await prisma.unifiedTransactions.count({
      where: { userId: seedContext.userId, sourceType: "manual" },
    });
    const splitCountBefore = await prisma.transactionSplit.count({
      where: { groupId: seedContext.groupId },
    });

    forceTransactionSplitCreateFailure = true;
    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            groupId: seedContext.groupId,
            manualTransaction: {
              type: "expense",
              amount: 33.3,
              dateTime: "2025-12-09T03:00:00.000Z",
              description: "Manual deve sumir",
              category: "Compras",
            },
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(500);
      expect(payload.success).toBe(false);
      expect(payload.error).toBe("Não foi possível criar divisão");
    } finally {
      forceTransactionSplitCreateFailure = false;
    }

    await expect(
      prisma.manualTransaction.count({
        where: { userId: seedContext.userId },
      })
    ).resolves.toBe(manualCountBefore);
    await expect(
      prisma.unifiedTransactions.count({
        where: { userId: seedContext.userId, sourceType: "manual" },
      })
    ).resolves.toBe(unifiedManualCountBefore);
    await expect(
      prisma.transactionSplit.count({
        where: { groupId: seedContext.groupId },
      })
    ).resolves.toBe(splitCountBefore);
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it("returns 400 when default weights are invalid", async () => {
    await prisma.splitGroupMember.update({
      where: {
        groupId_userId: {
          groupId: seedContext.groupId,
          userId: seedContext.participantUserId,
        },
      },
      data: {
        defaultWeight: 0,
      },
    });

    try {
      const request = new NextRequest(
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

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_PARTICIPANTS");
      expect(payload.error).toBe("Pesos padrão inválidos para divisão");
    } finally {
      await prisma.splitGroupMember.update({
        where: {
          groupId_userId: {
            groupId: seedContext.groupId,
            userId: seedContext.participantUserId,
          },
        },
        data: {
          defaultWeight: 1,
        },
      });
    }
  });

  it("normalizes zero-share participants and persists only positive shares", async () => {
    const thirdClerkId = `clerk_test_zero_share_${Date.now()}`;
    const thirdUser = await prisma.user.create({
      data: {
        clerkId: thirdClerkId,
        email: `split-zero-share-${Date.now()}@example.com`,
        cpf: nextUniqueCpf(),
        name: "Split Zero Share",
      },
    });

    await prisma.splitGroupMember.create({
      data: {
        groupId: seedContext.groupId,
        userId: thirdUser.id,
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
      },
    });

    const oddAmountTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-odd-${Date.now()}-${Math.random()}`,
        transactionName: "Compra ímpar",
        amount: 75.97,
        brazilianAmount: 75.97,
        currency: "BRL",
        transactionDate: new Date("2026-01-07T00:00:00Z"),
        transactionDateTime: new Date("2026-01-07T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 3,
        amountAbs: 75.97,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: oddAmountTransaction.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
              { userId: thirdUser.id, shareBps: 0 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.participants).toHaveLength(2);
      expect(
        payload.data.participants.some(
          (participant: { userId: string }) =>
            participant.userId === thirdUser.id
        )
      ).toBe(false);

      const savedParticipants =
        await prisma.transactionSplitParticipant.findMany({
          where: {
            transactionSplit: { unifiedTransactionId: oddAmountTransaction.id },
          },
          select: {
            userId: true,
            shareBps: true,
            shareAmountCents: true,
          },
        });

      expect(savedParticipants).toHaveLength(2);
      expect(
        savedParticipants.every(participant => participant.shareBps > 0)
      ).toBe(true);
      expect(
        savedParticipants.reduce(
          (sum, participant) => sum + participant.shareAmountCents,
          0
        )
      ).toBe(7597);
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: oddAmountTransaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: oddAmountTransaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: oddAmountTransaction.id },
      });
      await prisma.splitGroupMember.deleteMany({
        where: {
          groupId: seedContext.groupId,
          userId: thirdUser.id,
        },
      });
      await prisma.user.deleteMany({
        where: { id: thirdUser.id },
      });
    }
  });

  it("rejects a self-only debit split after normalization", async () => {
    const singleParticipantTransaction =
      await prisma.unifiedTransactions.create({
        data: {
          sourceType: "TEST",
          transactionId: `tx-single-${Date.now()}-${Math.random()}`,
          transactionName: "Compra inválida",
          amount: 52.4,
          brazilianAmount: 52.4,
          currency: "BRL",
          transactionDate: new Date("2026-01-08T00:00:00Z"),
          transactionDateTime: new Date("2026-01-08T12:00:00Z"),
          creditDebitType: "DEBITO",
          userId: seedContext.userId,
          monthYear: "2026-01",
          dayOfWeek: 4,
          amountAbs: 52.4,
          isInstallment: false,
          isBillPayment: false,
          isInvestment: false,
        },
      });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: singleParticipantTransaction.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 10000 },
              { userId: seedContext.participantUserId, shareBps: 0 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_PARTICIPANTS");
      expect(payload.error).toBe(
        "Esse split não gera valor a acertar. Selecione outra pessoa ou inclua mais participantes."
      );
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: {
            unifiedTransactionId: singleParticipantTransaction.id,
          },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: singleParticipantTransaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: singleParticipantTransaction.id },
      });
    }
  });

  it("rejects a payer-only debit split using default weights", async () => {
    const debitTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-default-payer-only-${Date.now()}-${Math.random()}`,
        transactionName: "Compra do próprio pagador",
        amount: 44.2,
        brazilianAmount: 44.2,
        currency: "BRL",
        transactionDate: new Date("2026-01-08T00:00:00Z"),
        transactionDateTime: new Date("2026-01-08T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 4,
        amountAbs: 44.2,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: debitTransaction.id,
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            participants: [{ userId: seedContext.userId }],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_PARTICIPANTS");
      expect(payload.error).toBe(
        "Esse split não gera valor a acertar. Selecione outra pessoa ou inclua mais participantes."
      );
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: debitTransaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: debitTransaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: debitTransaction.id },
      });
    }
  });

  it("rejects a credit split with one positive participant", async () => {
    const creditTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-credit-single-${Date.now()}-${Math.random()}`,
        transactionName: "Receita inválida",
        amount: 62.4,
        brazilianAmount: 62.4,
        currency: "BRL",
        transactionDate: new Date("2026-01-09T00:00:00Z"),
        transactionDateTime: new Date("2026-01-09T12:00:00Z"),
        creditDebitType: "CREDITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 5,
        amountAbs: 62.4,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: creditTransaction.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 0 },
              { userId: seedContext.participantUserId, shareBps: 10000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_PARTICIPANTS");
      expect(payload.error).toBe(
        "Transações de crédito precisam de mais de um participante com percentual maior que 0"
      );
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: creditTransaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: creditTransaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: creditTransaction.id },
      });
    }
  });

  it("rejects a split when the group has only one active member", async () => {
    await prisma.splitGroupMember.update({
      where: {
        groupId_userId: {
          groupId: seedContext.groupId,
          userId: seedContext.participantUserId,
        },
      },
      data: {
        status: "LEFT",
      },
    });

    const transaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-one-active-${Date.now()}-${Math.random()}`,
        transactionName: "Compra sem grupo suficiente",
        amount: 41.2,
        brazilianAmount: 41.2,
        currency: "BRL",
        transactionDate: new Date("2026-01-12T00:00:00Z"),
        transactionDateTime: new Date("2026-01-12T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 41.2,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: transaction.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 0 },
              { userId: seedContext.participantUserId, shareBps: 10000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("GROUP_INSUFFICIENT_MEMBERS");
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplit: { unifiedTransactionId: transaction.id } },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: transaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: transaction.id },
      });
      await prisma.splitGroupMember.update({
        where: {
          groupId_userId: {
            groupId: seedContext.groupId,
            userId: seedContext.participantUserId,
          },
        },
        data: {
          status: "ACTIVE",
        },
      });
    }
  });

  it("creates a split for installment transactions", async () => {
    const installmentTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-installment-${Date.now()}-${Math.random()}`,
        transactionName: "Compra parcelada elegível",
        amount: 95.5,
        brazilianAmount: 95.5,
        currency: "BRL",
        transactionDate: new Date("2026-01-05T00:00:00Z"),
        transactionDateTime: new Date("2026-01-05T12:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 95.5,
        isInstallment: true,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: installmentTransaction.id,
            groupId: seedContext.groupId,
            useDefaultWeights: true,
            participants: [
              { userId: seedContext.userId },
              { userId: seedContext.participantUserId },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.unifiedTransactionId).toBe(installmentTransaction.id);
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: { unifiedTransactionId: installmentTransaction.id },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: { unifiedTransactionId: installmentTransaction.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: installmentTransaction.id },
      });
    }
  });

  it("creates a checkpoint after POST when the open window reaches zero", async () => {
    const txA = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-checkpoint-a-${Date.now()}`,
        transactionName: "Checkpoint A",
        amount: 100,
        brazilianAmount: 100,
        currency: "BRL",
        transactionDate: new Date("2026-01-20T00:00:00Z"),
        transactionDateTime: new Date("2026-01-20T10:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 100,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    const txB = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-checkpoint-b-${Date.now()}`,
        transactionName: "Checkpoint B",
        amount: 100,
        brazilianAmount: 100,
        currency: "BRL",
        transactionDate: new Date("2026-01-21T00:00:00Z"),
        transactionDateTime: new Date("2026-01-21T10:00:00Z"),
        creditDebitType: "CREDITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 2,
        amountAbs: 100,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    try {
      const requestOne = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: txA.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );
      const responseOne = await POST(requestOne);
      if (!responseOne) throw new Error("No response from first POST");
      expect(responseOne.status).toBe(201);

      const requestTwo = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: txB.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );
      const responseTwo = await POST(requestTwo);
      if (!responseTwo) throw new Error("No response from second POST");
      expect(responseTwo.status).toBe(201);

      const checkpoints = await prisma.splitBalanceCheckpoint.findMany({
        where: { groupId: seedContext.groupId },
      });
      expect(checkpoints).toHaveLength(1);

      const balancesRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
      );
      const balancesResponse = await GET(balancesRequest);
      if (!balancesResponse) throw new Error("No response from balances GET");
      const balancesPayload = await balancesResponse.json();

      expect(balancesResponse.status).toBe(200);
      expect(balancesPayload.data.transfers).toEqual([]);
      expect(balancesPayload.data.currentUserPayableTransfers).toEqual([]);
      expect(balancesPayload.data.currentUserBalanceView).toEqual({
        youOweTotalCents: 0,
        owedToYouTotalCents: 0,
        youOwe: [],
        owedToYou: [],
        isSettledForCurrentUser: true,
      });
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: {
            groupId: seedContext.groupId,
            unifiedTransactionId: { in: [txA.id, txB.id] },
          },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: {
          groupId: seedContext.groupId,
          unifiedTransactionId: { in: [txA.id, txB.id] },
        },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: { groupId: seedContext.groupId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [txA.id, txB.id] } },
      });
    }
  });

  it("rolls back every newer checkpoint when creating a split from historical transaction", async () => {
    const historicalTx = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `tx-historical-split-${Date.now()}`,
        transactionName: "Histórico split",
        amount: 95,
        brazilianAmount: 95,
        currency: "BRL",
        transactionDate: new Date("2026-01-10T00:00:00Z"),
        transactionDateTime: new Date("2026-01-10T10:00:00Z"),
        creditDebitType: "DEBITO",
        userId: seedContext.userId,
        monthYear: "2026-01",
        dayOfWeek: 1,
        amountAbs: 95,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });

    const remainingCheckpoint = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seedContext.groupId,
        createdAt: new Date("2026-01-08T10:00:00Z"),
      },
    });
    const removedCheckpointA = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seedContext.groupId,
        createdAt: new Date("2026-01-12T10:00:00Z"),
      },
    });
    const removedCheckpointB = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seedContext.groupId,
        createdAt: new Date("2026-01-15T10:00:00Z"),
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unifiedTransactionId: historicalTx.id,
            groupId: seedContext.groupId,
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);

      const checkpoints = await prisma.splitBalanceCheckpoint.findMany({
        where: { groupId: seedContext.groupId },
        orderBy: { createdAt: "asc" },
      });
      expect(checkpoints.map(item => item.id)).toEqual([
        remainingCheckpoint.id,
      ]);
      expect(checkpoints.find(item => item.id === removedCheckpointA.id)).toBe(
        undefined
      );
      expect(checkpoints.find(item => item.id === removedCheckpointB.id)).toBe(
        undefined
      );
    } finally {
      await prisma.transactionSplitParticipant.deleteMany({
        where: {
          transactionSplit: {
            groupId: seedContext.groupId,
            unifiedTransactionId: historicalTx.id,
          },
        },
      });
      await prisma.transactionSplit.deleteMany({
        where: {
          groupId: seedContext.groupId,
          unifiedTransactionId: historicalTx.id,
        },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: {
          groupId: seedContext.groupId,
          id: {
            in: [
              remainingCheckpoint.id,
              removedCheckpointA.id,
              removedCheckpointB.id,
            ],
          },
        },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: historicalTx.id },
      });
    }
  });

  it("rolls back checkpoints when embedded manual date is historical", async () => {
    const remainingCheckpoint = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seedContext.groupId,
        createdAt: new Date("2026-01-08T10:00:00Z"),
      },
    });
    const removedCheckpoint = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seedContext.groupId,
        createdAt: new Date("2026-01-15T10:00:00Z"),
      },
    });
    let createdManualId: string | null = null;
    let createdUnifiedId: string | null = null;

    try {
      const request = new NextRequest(
        "http://localhost/api/transaction-splits",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            groupId: seedContext.groupId,
            manualTransaction: {
              type: "expense",
              amount: 95,
              dateTime: "2026-01-10T10:00:00.000Z",
              description: "Manual histórica",
              category: "Compras",
            },
            participants: [
              { userId: seedContext.userId, shareBps: 5000 },
              { userId: seedContext.participantUserId, shareBps: 5000 },
            ],
          }),
        }
      );

      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      createdUnifiedId = payload.data.unifiedTransactionId;

      const manualRecord = await prisma.manualTransaction.findFirst({
        where: {
          userId: seedContext.userId,
          description: "Manual histórica",
        },
      });
      createdManualId = manualRecord?.id ?? null;
      expect(createdManualId).not.toBeNull();

      const checkpoints = await prisma.splitBalanceCheckpoint.findMany({
        where: { groupId: seedContext.groupId },
        orderBy: { createdAt: "asc" },
      });
      expect(checkpoints.map(item => item.id)).toEqual([
        remainingCheckpoint.id,
      ]);
      expect(checkpoints.find(item => item.id === removedCheckpoint.id)).toBe(
        undefined
      );
    } finally {
      if (createdUnifiedId) {
        await prisma.transactionSplitParticipant.deleteMany({
          where: {
            transactionSplit: {
              groupId: seedContext.groupId,
              unifiedTransactionId: createdUnifiedId,
            },
          },
        });
        await prisma.transactionSplit.deleteMany({
          where: {
            groupId: seedContext.groupId,
            unifiedTransactionId: createdUnifiedId,
          },
        });
        await prisma.unifiedTransactions.deleteMany({
          where: { id: createdUnifiedId },
        });
      }
      if (createdManualId) {
        await prisma.manualTransaction.deleteMany({
          where: { id: createdManualId },
        });
      }
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: {
          groupId: seedContext.groupId,
          id: { in: [remainingCheckpoint.id, removedCheckpoint.id] },
        },
      });
    }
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

  it("returns minimal payload for view=ids", async () => {
    const { transaction, split } = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Transaction IDs View",
      transactionDateTime: new Date("2025-12-22T10:00:00Z"),
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=ids`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0]).toEqual(
      expect.objectContaining({
        id: split.id,
        unifiedTransactionId: transaction.id,
        unifiedTransaction: expect.objectContaining({
          transactionDateTime: expect.anything(),
        }),
      })
    );
    expect(payload.data[0]).not.toHaveProperty("participants");
    expect(payload.data[0]).not.toHaveProperty("group");

    await prisma.transactionSplitParticipant.deleteMany({
      where: { transactionSplitId: split.id },
    });
    await prisma.transactionSplit.deleteMany({ where: { id: split.id } });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: transaction.id },
    });
  });

  it("scopes active/history/balances to the latest checkpoint and keeps ids unscoped", async () => {
    const oldSplit = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Old split before checkpoint",
      transactionDateTime: new Date("2025-12-18T10:00:00Z"),
    });

    const checkpoint = await prisma.splitBalanceCheckpoint.create({
      data: { groupId: seedContext.groupId },
    });

    const newSplit = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "New split after checkpoint",
      transactionDateTime: new Date("2025-12-22T10:00:00Z"),
    });

    try {
      const activeRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=active`
      );
      const activeResponse = await GET(activeRequest);
      if (!activeResponse) throw new Error("No response from active GET");
      const activePayload = await activeResponse.json();

      expect(activeResponse.status).toBe(200);
      expect(activePayload.data).toHaveLength(1);
      expect(activePayload.data[0].id).toBe(newSplit.split.id);

      const historyRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=history`
      );
      const historyResponse = await GET(historyRequest);
      if (!historyResponse) throw new Error("No response from history GET");
      const historyPayload = await historyResponse.json();

      expect(historyResponse.status).toBe(200);
      expect(historyPayload.data).toHaveLength(1);
      expect(historyPayload.data[0].id).toBe(oldSplit.split.id);

      const checkpointRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=checkpoint`
      );
      const checkpointResponse = await GET(checkpointRequest);
      if (!checkpointResponse) {
        throw new Error("No response from checkpoint GET");
      }
      const checkpointPayload = await checkpointResponse.json();

      expect(checkpointResponse.status).toBe(200);
      expect(
        new Date(checkpointPayload.data.latestCheckpointAt).toISOString()
      ).toBe(checkpoint.createdAt.toISOString());
      expect(checkpointPayload.data.historicalSplitCount).toBe(1);
      expect(checkpointPayload.data.checkpoints).toEqual([
        {
          checkpointAt: checkpoint.createdAt.toISOString(),
          previousCheckpointAt: null,
        },
      ]);

      const balancesRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
      );
      const balancesResponse = await GET(balancesRequest);
      if (!balancesResponse) throw new Error("No response from balances GET");
      const balancesPayload = await balancesResponse.json();

      expect(balancesResponse.status).toBe(200);
      expect(balancesPayload.data.transfers).toEqual([
        expect.objectContaining({
          payerUserId: seedContext.participantUserId,
          recipientUserId: seedContext.userId,
          amountCents: 2500,
        }),
      ]);
      expect(balancesPayload.data.currentUserPayableTransfers).toEqual([]);

      const idsRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=ids`
      );
      const idsResponse = await GET(idsRequest);
      if (!idsResponse) throw new Error("No response from ids GET");
      const idsPayload = await idsResponse.json();

      const ids = idsPayload.data.map(
        (item: { unifiedTransactionId: string }) => item.unifiedTransactionId
      );
      expect(ids).toContain(oldSplit.transaction.id);
      expect(ids).toContain(newSplit.transaction.id);
    } finally {
      await cleanupTransactionWithSplitItems([oldSplit, newSplit]);
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: { groupId: seedContext.groupId },
      });
    }
  });

  it("returns segmented history when history range params are provided", async () => {
    const splitBeforeOldest = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Split before oldest checkpoint",
      transactionDateTime: new Date("2025-12-10T10:00:00Z"),
    });

    const olderCheckpoint = await prisma.splitBalanceCheckpoint.create({
      data: { groupId: seedContext.groupId },
    });

    const splitBetween = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Split between checkpoints",
      transactionDateTime: new Date("2025-12-15T10:00:00Z"),
    });

    const newestCheckpoint = await prisma.splitBalanceCheckpoint.create({
      data: { groupId: seedContext.groupId },
    });

    const splitCurrent = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Split after newest checkpoint",
      transactionDateTime: new Date("2025-12-20T10:00:00Z"),
    });

    try {
      const checkpointRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=checkpoint`
      );
      const checkpointResponse = await GET(checkpointRequest);
      if (!checkpointResponse) {
        throw new Error("No response from checkpoint GET");
      }
      const checkpointPayload = await checkpointResponse.json();

      expect(checkpointResponse.status).toBe(200);
      expect(checkpointPayload.data.checkpoints).toEqual([
        {
          checkpointAt: newestCheckpoint.createdAt.toISOString(),
          previousCheckpointAt: olderCheckpoint.createdAt.toISOString(),
        },
        {
          checkpointAt: olderCheckpoint.createdAt.toISOString(),
          previousCheckpointAt: null,
        },
      ]);

      const middleHistoryRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=history&historyEndAt=${encodeURIComponent(
          newestCheckpoint.createdAt.toISOString()
        )}&historyStartAfter=${encodeURIComponent(olderCheckpoint.createdAt.toISOString())}`
      );
      const middleHistoryResponse = await GET(middleHistoryRequest);
      if (!middleHistoryResponse) {
        throw new Error("No response from segmented history GET");
      }
      const middleHistoryPayload = await middleHistoryResponse.json();

      expect(middleHistoryResponse.status).toBe(200);
      expect(middleHistoryPayload.data).toHaveLength(1);
      expect(middleHistoryPayload.data[0].id).toBe(splitBetween.split.id);

      const oldestHistoryRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=history&historyEndAt=${encodeURIComponent(
          olderCheckpoint.createdAt.toISOString()
        )}`
      );
      const oldestHistoryResponse = await GET(oldestHistoryRequest);
      if (!oldestHistoryResponse) {
        throw new Error("No response from oldest history GET");
      }
      const oldestHistoryPayload = await oldestHistoryResponse.json();

      expect(oldestHistoryResponse.status).toBe(200);
      expect(oldestHistoryPayload.data).toHaveLength(1);
      expect(oldestHistoryPayload.data[0].id).toBe(splitBeforeOldest.split.id);

      const currentRequest = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}`
      );
      const currentResponse = await GET(currentRequest);
      if (!currentResponse) throw new Error("No response from active GET");
      const currentPayload = await currentResponse.json();

      expect(currentResponse.status).toBe(200);
      expect(currentPayload.data).toHaveLength(1);
      expect(currentPayload.data[0].id).toBe(splitCurrent.split.id);
    } finally {
      await cleanupTransactionWithSplitItems([
        splitBeforeOldest,
        splitBetween,
        splitCurrent,
      ]);
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: { groupId: seedContext.groupId },
      });
    }
  });

  it("returns 400 for invalid history range params", async () => {
    const invalidRequest = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=history&historyEndAt=not-a-date`
    );
    const invalidResponse = await GET(invalidRequest);
    if (!invalidResponse) throw new Error("No response from invalid GET");
    const invalidPayload = await invalidResponse.json();

    expect(invalidResponse.status).toBe(400);
    expect(invalidPayload).toEqual({
      success: false,
      error: "Parâmetro de histórico inválido",
    });
  });

  it("rejects view=full after the rename", async () => {
    const response = await GET(
      new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=full`
      )
    );
    if (!response) throw new Error("No response from invalid GET");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Parâmetros inválidos",
    });
  });

  it("filters by days window when provided", async () => {
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);

    const recent = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Recent transaction",
      transactionDateTime: recentDate,
    });
    const old = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Old transaction",
      transactionDateTime: oldDate,
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&days=30&view=ids`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].unifiedTransactionId).toBe(recent.transaction.id);

    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        transactionSplitId: { in: [recent.split.id, old.split.id] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: { in: [recent.split.id, old.split.id] } },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: { in: [recent.transaction.id, old.transaction.id] } },
    });
  });

  it("paginates results with an opaque cursor aligned to transaction date and id", async () => {
    const oldest = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Oldest by date, created first",
      transactionDateTime: new Date("2025-12-23T10:00:00Z"),
    });
    const newest = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Newest by date, created second",
      transactionDateTime: new Date("2025-12-25T10:00:00Z"),
    });
    const middle = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Middle by date, created third",
      transactionDateTime: new Date("2025-12-24T10:00:00Z"),
    });

    const requestPage1 = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&limit=2`
    );
    const responsePage1 = await GET(requestPage1);
    if (!responsePage1) throw new Error("No response from GET");
    const payloadPage1 = await responsePage1.json();

    expect(responsePage1.status).toBe(200);
    expect(payloadPage1.success).toBe(true);
    expect(payloadPage1.data).toHaveLength(2);
    expect(payloadPage1.pagination.hasMore).toBe(true);
    expect(payloadPage1.pagination.nextCursor).toBeTruthy();
    expect(payloadPage1.pagination.nextCursor).not.toBe(
      payloadPage1.data.at(-1).id
    );
    const decodedCursor = JSON.parse(
      Buffer.from(payloadPage1.pagination.nextCursor, "base64url").toString(
        "utf8"
      )
    );
    expect(decodedCursor).toEqual(
      expect.objectContaining({
        id: payloadPage1.data.at(-1).id,
        transactionDateTime: "2025-12-24T10:00:00.000Z",
      })
    );
    expect(
      payloadPage1.data.map(
        (item: { unifiedTransaction: { transactionDateTime: string } }) =>
          new Date(item.unifiedTransaction.transactionDateTime).toISOString()
      )
    ).toEqual(["2025-12-25T10:00:00.000Z", "2025-12-24T10:00:00.000Z"]);

    const requestPage2 = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&limit=2&cursor=${payloadPage1.pagination.nextCursor}`
    );
    const responsePage2 = await GET(requestPage2);
    if (!responsePage2) throw new Error("No response from GET");
    const payloadPage2 = await responsePage2.json();

    expect(responsePage2.status).toBe(200);
    expect(payloadPage2.success).toBe(true);
    expect(payloadPage2.data).toHaveLength(1);
    expect(payloadPage2.pagination.hasMore).toBe(false);
    expect(payloadPage2.data[0].unifiedTransactionId).toBe(
      oldest.transaction.id
    );

    const returnedIds = [
      ...payloadPage1.data.map(
        (item: { unifiedTransactionId: string }) => item.unifiedTransactionId
      ),
      ...payloadPage2.data.map(
        (item: { unifiedTransactionId: string }) => item.unifiedTransactionId
      ),
    ];
    expect(returnedIds).toEqual([
      newest.transaction.id,
      middle.transaction.id,
      oldest.transaction.id,
    ]);

    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        transactionSplitId: {
          in: [oldest.split.id, newest.split.id, middle.split.id],
        },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: {
        id: { in: [oldest.split.id, newest.split.id, middle.split.id] },
      },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        id: {
          in: [
            oldest.transaction.id,
            newest.transaction.id,
            middle.transaction.id,
          ],
        },
      },
    });
  });

  it("returns 400 for malformed pagination cursors without reporting to Sentry", async () => {
    (Sentry.captureException as jest.Mock).mockClear();

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&cursor=not-a-cursor`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error).toBe("Cursor inválido");
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("paginates splits with the same transaction timestamp using the opaque cursor id", async () => {
    const sharedTimestamp = new Date("2025-12-26T10:00:00Z");
    const first = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Same timestamp split 1",
      transactionDateTime: sharedTimestamp,
    });
    const second = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Same timestamp split 2",
      transactionDateTime: sharedTimestamp,
    });

    const requestPage1 = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&limit=1`
    );
    const responsePage1 = await GET(requestPage1);
    if (!responsePage1) throw new Error("No response from GET");
    const payloadPage1 = await responsePage1.json();

    expect(responsePage1.status).toBe(200);
    expect(payloadPage1.success).toBe(true);
    expect(payloadPage1.data).toHaveLength(1);
    expect(payloadPage1.pagination.hasMore).toBe(true);
    expect(payloadPage1.pagination.nextCursor).toBeTruthy();
    expect(
      JSON.parse(
        Buffer.from(payloadPage1.pagination.nextCursor, "base64url").toString(
          "utf8"
        )
      )
    ).toEqual(
      expect.objectContaining({
        id: payloadPage1.data[0].id,
        transactionDateTime: sharedTimestamp.toISOString(),
      })
    );

    const requestPage2 = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&limit=1&cursor=${payloadPage1.pagination.nextCursor}`
    );
    const responsePage2 = await GET(requestPage2);
    if (!responsePage2) throw new Error("No response from GET");
    const payloadPage2 = await responsePage2.json();

    expect(responsePage2.status).toBe(200);
    expect(payloadPage2.success).toBe(true);
    expect(payloadPage2.data).toHaveLength(1);
    expect(payloadPage2.pagination.hasMore).toBe(false);
    expect([
      payloadPage1.data[0].unifiedTransactionId,
      payloadPage2.data[0].unifiedTransactionId,
    ]).toEqual(
      expect.arrayContaining([first.transaction.id, second.transaction.id])
    );
    expect(payloadPage1.data[0].unifiedTransactionId).not.toBe(
      payloadPage2.data[0].unifiedTransactionId
    );

    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        transactionSplitId: { in: [first.split.id, second.split.id] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: { in: [first.split.id, second.split.id] } },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: { in: [first.transaction.id, second.transaction.id] } },
    });
  });

  it("returns 500 and captures sentry exception when the list query fails", async () => {
    const captureExceptionMock = jest.mocked(Sentry.captureException);
    captureExceptionMock.mockClear();
    const findManySpy = jest
      .spyOn(prisma.transactionSplit, "findMany")
      .mockRejectedValueOnce(new Error("list db error"));

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=ids`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Erro ao buscar divisões",
    });
    expect(captureExceptionMock).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          action: "transaction_splits_list",
        }),
      })
    );

    findManySpy.mockRestore();
  });

  it("returns monthly summary data for the chart route", async () => {
    await prisma.user.update({
      where: { id: seedContext.userId },
      data: { monthStartDay: 1 },
    });

    const december = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "December split",
      transactionDateTime: new Date("2025-12-12T10:00:00Z"),
      amount: 120,
      participantShareAmountsCents: [4000, 8000],
    });
    const february = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "February split",
      transactionDateTime: new Date("2026-02-08T10:00:00Z"),
      amount: 80,
      participantShareAmountsCents: [3000, 5000],
      creditDebitType: "CREDITO",
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=summary`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    const periods = getCustomMonthPeriods(6, 1);
    const decemberIndex = periods.findIndex(period => period.key === "2025-12");
    const februaryIndex = periods.findIndex(period => period.key === "2026-02");

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.monthlyTotals).toHaveLength(6);
    expect(payload.data.userShareMonthlyTotals).toHaveLength(6);
    expect(payload.data.monthlyExpenseTotals).toHaveLength(6);
    expect(payload.data.monthlyIncomeTotals).toHaveLength(6);
    expect(payload.data.userShareMonthlyExpenseTotals).toHaveLength(6);
    expect(payload.data.userShareMonthlyIncomeTotals).toHaveLength(6);
    expect(decemberIndex).toBeGreaterThanOrEqual(0);
    expect(februaryIndex).toBeGreaterThanOrEqual(0);
    expect(payload.data.monthlyTotals[decemberIndex].total).toBe(120);
    expect(payload.data.userShareMonthlyTotals[decemberIndex].total).toBe(40);
    expect(payload.data.monthlyTotals[februaryIndex].total).toBe(80);
    expect(payload.data.userShareMonthlyTotals[februaryIndex].total).toBe(30);
    expect(payload.data.monthlyExpenseTotals[decemberIndex].total).toBe(120);
    expect(payload.data.monthlyIncomeTotals[decemberIndex].total).toBe(0);
    expect(payload.data.monthlyExpenseTotals[februaryIndex].total).toBe(0);
    expect(payload.data.monthlyIncomeTotals[februaryIndex].total).toBe(80);
    expect(
      payload.data.userShareMonthlyExpenseTotals[decemberIndex].total
    ).toBe(40);
    expect(payload.data.userShareMonthlyIncomeTotals[decemberIndex].total).toBe(
      0
    );
    expect(
      payload.data.userShareMonthlyExpenseTotals[februaryIndex].total
    ).toBe(0);
    expect(payload.data.userShareMonthlyIncomeTotals[februaryIndex].total).toBe(
      30
    );

    await prisma.transactionSplitParticipant.deleteMany({
      where: {
        transactionSplitId: { in: [december.split.id, february.split.id] },
      },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: { in: [december.split.id, february.split.id] } },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        id: { in: [december.transaction.id, february.transaction.id] },
      },
    });
  });

  it("returns 400 when balances view is requested without groupId", async () => {
    const request = new NextRequest(
      "http://localhost/api/transaction-splits?view=balances"
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({ success: false, error: "Grupo inválido" });
  });

  it("returns net balances for view=balances with mixed DEBITO/CREDITO", async () => {
    const debit = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Balance debit transaction",
      transactionDateTime: new Date("2026-01-10T10:00:00Z"),
      amount: 100,
      participantShareAmountsCents: [2000, 8000],
      creditDebitType: "DEBITO",
    });
    const credit = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Balance credit transaction",
      transactionDateTime: new Date("2026-01-11T10:00:00Z"),
      amount: 60,
      participantShareAmountsCents: [3000, 3000],
      creditDebitType: "CREDITO",
    });
    const otherPayerDebit = await createTransactionWithSplit({
      userId: seedContext.participantUserId,
      participantUserId: seedContext.userId,
      groupId: seedContext.groupId,
      transactionName: "Balance reverse debit transaction",
      transactionDateTime: new Date("2026-01-12T10:00:00Z"),
      amount: 24,
      participantShareAmountsCents: [1200, 1200],
      creditDebitType: "DEBITO",
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.transfers).toEqual([
      expect.objectContaining({
        payerUserId: seedContext.participantUserId,
        recipientUserId: seedContext.userId,
        amountCents: 3800,
      }),
    ]);
    expect(payload.data.currentUserPayableTransfers).toEqual([]);
    expect(payload.data.currentUserBalanceView).toEqual({
      youOweTotalCents: 0,
      owedToYouTotalCents: 3800,
      youOwe: [],
      owedToYou: [
        expect.objectContaining({
          payerUserId: seedContext.participantUserId,
          recipientUserId: seedContext.userId,
          amountCents: 3800,
        }),
      ],
      isSettledForCurrentUser: false,
    });
    expect(payload.data.transfers[0]).not.toHaveProperty("email");

    await cleanupTransactionWithSplitItems([debit, credit, otherPayerDebit]);
  });

  it("returns the current user payable balance when the authenticated member is the debtor", async () => {
    const debtorSplit = await createTransactionWithSplit({
      userId: seedContext.participantUserId,
      participantUserId: seedContext.userId,
      groupId: seedContext.groupId,
      transactionName: "Current user owes money",
      transactionDateTime: new Date("2026-01-12T14:00:00Z"),
      amount: 90,
      participantShareAmountsCents: [4500, 4500],
      creditDebitType: "DEBITO",
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.transfers).toEqual([
      expect.objectContaining({
        payerUserId: seedContext.userId,
        recipientUserId: seedContext.participantUserId,
        amountCents: 4500,
      }),
    ]);
    expect(payload.data.currentUserPayableTransfers).toEqual([
      expect.objectContaining({
        payerUserId: seedContext.userId,
        recipientUserId: seedContext.participantUserId,
        amountCents: 4500,
      }),
    ]);
    expect(payload.data.currentUserBalanceView).toEqual({
      youOweTotalCents: 4500,
      owedToYouTotalCents: 0,
      youOwe: [
        expect.objectContaining({
          payerUserId: seedContext.userId,
          recipientUserId: seedContext.participantUserId,
          amountCents: 4500,
        }),
      ],
      owedToYou: [],
      isSettledForCurrentUser: false,
    });

    await cleanupTransactionWithSplitItems([debtorSplit]);
  });

  it("excludes voided splits from balances view", async () => {
    const active = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Active balance split",
      transactionDateTime: new Date("2026-01-13T10:00:00Z"),
      amount: 100,
      participantShareAmountsCents: [5000, 5000],
      creditDebitType: "DEBITO",
    });
    const voided = await createTransactionWithSplit({
      userId: seedContext.userId,
      participantUserId: seedContext.participantUserId,
      groupId: seedContext.groupId,
      transactionName: "Voided balance split",
      transactionDateTime: new Date("2026-01-14T10:00:00Z"),
      amount: 100,
      participantShareAmountsCents: [3000, 7000],
      creditDebitType: "DEBITO",
    });

    await prisma.transactionSplit.update({
      where: { id: voided.split.id },
      data: { voidedAt: new Date() },
    });

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.transfers).toEqual([
      expect.objectContaining({
        payerUserId: seedContext.participantUserId,
        recipientUserId: seedContext.userId,
        amountCents: 5000,
      }),
    ]);
    expect(payload.data.currentUserPayableTransfers).toEqual([]);
    expect(payload.data.currentUserBalanceView).toEqual({
      youOweTotalCents: 0,
      owedToYouTotalCents: 5000,
      youOwe: [],
      owedToYou: [
        expect.objectContaining({
          payerUserId: seedContext.participantUserId,
          recipientUserId: seedContext.userId,
          amountCents: 5000,
        }),
      ],
      isSettledForCurrentUser: false,
    });

    await cleanupTransactionWithSplitItems([active, voided]);
  });

  it("marks the current user settled when balances exist only between other members", async () => {
    const thirdClerkId = `clerk_test_third_${Date.now()}`;
    const thirdUser = await prisma.user.create({
      data: {
        clerkId: thirdClerkId,
        email: `split-third-${Date.now()}@example.com`,
        cpf: nextUniqueCpf(),
        name: "Split Third",
      },
    });
    let externalSplit: Awaited<
      ReturnType<typeof createTransactionWithSplit>
    > | null = null;

    await prisma.splitGroupMember.create({
      data: {
        groupId: seedContext.groupId,
        userId: thirdUser.id,
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
      },
    });

    try {
      externalSplit = await createTransactionWithSplit({
        userId: seedContext.participantUserId,
        participantUserId: thirdUser.id,
        groupId: seedContext.groupId,
        transactionName: "Balance between other members",
        transactionDateTime: new Date("2026-01-15T10:00:00Z"),
        amount: 70,
      });

      const request = new NextRequest(
        `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      expect(payload.data.transfers).toEqual([
        expect.objectContaining({
          payerUserId: thirdUser.id,
          recipientUserId: seedContext.participantUserId,
          amountCents: 3500,
        }),
      ]);
      expect(payload.data.currentUserPayableTransfers).toEqual([]);
      expect(payload.data.currentUserBalanceView).toEqual({
        youOweTotalCents: 0,
        owedToYouTotalCents: 0,
        youOwe: [],
        owedToYou: [],
        isSettledForCurrentUser: true,
      });
    } finally {
      if (externalSplit) {
        await cleanupTransactionWithSplitItems([externalSplit]);
      }
      await prisma.splitGroupMember.deleteMany({
        where: {
          groupId: seedContext.groupId,
          userId: thirdUser.id,
        },
      });
      await prisma.user.deleteMany({
        where: { id: thirdUser.id },
      });
    }
  });

  it("returns 400 when summary view is requested without groupId", async () => {
    const request = new NextRequest(
      "http://localhost/api/transaction-splits?view=summary"
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({ success: false, error: "Grupo inválido" });
  });

  it("returns 500 and captures sentry exception when summary query fails", async () => {
    const captureExceptionMock = jest.mocked(Sentry.captureException);
    captureExceptionMock.mockClear();
    const findManySpy = jest
      .spyOn(prisma.transactionSplit, "findMany")
      .mockRejectedValueOnce(new Error("summary db error"));

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=summary`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Erro ao buscar resumo dos gastos",
    });
    expect(captureExceptionMock).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: { action: "transaction_splits_summary" },
        extra: { groupId: seedContext.groupId },
      })
    );

    findManySpy.mockRestore();
  });

  it("returns 500 and captures sentry exception when balances query fails", async () => {
    const captureExceptionMock = jest.mocked(Sentry.captureException);
    captureExceptionMock.mockClear();
    const findManySpy = jest
      .spyOn(prisma.transactionSplit, "findMany")
      .mockRejectedValueOnce(new Error("balances db error"));

    const request = new NextRequest(
      `http://localhost/api/transaction-splits?groupId=${seedContext.groupId}&view=balances`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Erro ao buscar saldo de divisão",
    });
    expect(captureExceptionMock).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: { action: "transaction_splits_balances" },
        extra: expect.objectContaining({
          groupId: seedContext.groupId,
          splitCount: expect.any(Number),
          settlementCount: expect.any(Number),
          activeMemberCount: expect.any(Number),
        }),
      })
    );

    findManySpy.mockRestore();
  });
});
