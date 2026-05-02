/** @jest-environment node */

import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import * as splitBalanceCheckpoints from "@/lib/expense-splitting/split-balance-checkpoints";
import {
  buildTransferPlanEdges,
  computeMemberNetPositions,
} from "@/lib/expense-splitting/split-balances";
import { GET, POST } from "./route";
import { describeIfDb } from "@/test/db-test-helpers";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.setTimeout(30000);

type Seed = {
  ownerUserId: string;
  memberUserId: string;
  outsiderUserId: string;
  ownerClerkId: string;
  outsiderClerkId: string;
  ownerCpf: string;
  memberCpf: string;
  outsiderCpf: string;
  groupId: string;
  eligiblePixTxId: string;
  nonMemberPixTxId: string;
  pixLikeNameNonPixTxId: string;
  nonPixTxId: string;
  alreadyRegisteredTxId: string;
  otherUserPixTxId: string;
  debtTransactionId: string;
  debtSplitId: string;
};

const seed: Seed = {
  ownerUserId: "",
  memberUserId: "",
  outsiderUserId: "",
  ownerClerkId: "",
  outsiderClerkId: "",
  ownerCpf: "",
  memberCpf: "",
  outsiderCpf: "",
  groupId: "",
  eligiblePixTxId: "",
  nonMemberPixTxId: "",
  pixLikeNameNonPixTxId: "",
  nonPixTxId: "",
  alreadyRegisteredTxId: "",
  otherUserPixTxId: "",
  debtTransactionId: "",
  debtSplitId: "",
};

function buildUniqueCpf(seedNumber: number) {
  return String(seedNumber).padStart(11, "0").slice(-11);
}

function baseTxData(overrides: {
  transactionName: string;
  transactionType: string;
  partieCnpjCpf: string;
}) {
  const recentDateTime = new Date();
  recentDateTime.setDate(recentDateTime.getDate() - 10);
  const transactionDate = new Date(recentDateTime);
  transactionDate.setHours(0, 0, 0, 0);

  return {
    sourceType: "TEST",
    transactionId: `tx-${Date.now()}-${Math.random()}`,
    transactionName: overrides.transactionName,
    amount: 80,
    brazilianAmount: 80,
    currency: "BRL",
    transactionDate,
    transactionDateTime: recentDateTime,
    creditDebitType: "DEBITO" as const,
    userId: seed.ownerUserId,
    monthYear: `${recentDateTime.getUTCFullYear()}-${String(
      recentDateTime.getUTCMonth() + 1
    ).padStart(2, "0")}`,
    dayOfWeek: recentDateTime.getUTCDay(),
    amountAbs: 80,
    isInstallment: false,
    isBillPayment: false,
    isInvestment: false,
    transactionType: overrides.transactionType,
    partieCnpjCpf: overrides.partieCnpjCpf,
  };
}

async function createOwnerDebtToMember(amountCents: number) {
  const amount = amountCents / 100;
  const debtTransaction = await prisma.unifiedTransactions.create({
    data: {
      sourceType: "TEST",
      transactionId: `debt-balance-${Date.now()}-${Math.random()}`,
      transactionName: "Despesa temporária para saldo",
      amount,
      brazilianAmount: amount,
      currency: "BRL",
      transactionDate: new Date("2026-03-20T00:00:00.000Z"),
      transactionDateTime: new Date("2026-03-20T20:00:00.000Z"),
      creditDebitType: "DEBITO",
      userId: seed.memberUserId,
      monthYear: "2026-03",
      dayOfWeek: 5,
      amountAbs: amount,
      isInstallment: false,
      isBillPayment: false,
      isInvestment: false,
      transactionType: "PIX",
      partieCnpjCpf: seed.ownerCpf,
    },
  });

  const debtSplit = await prisma.transactionSplit.create({
    data: {
      unifiedTransactionId: debtTransaction.id,
      groupId: seed.groupId,
      createdByUserId: seed.memberUserId,
      participants: {
        create: [
          {
            userId: seed.memberUserId,
            shareBps: 0,
            shareAmountCents: 0,
          },
          {
            userId: seed.ownerUserId,
            shareBps: 10000,
            shareAmountCents: amountCents,
          },
        ],
      },
    },
  });

  return {
    debtTransactionId: debtTransaction.id,
    debtSplitId: debtSplit.id,
  };
}

async function getTransferPlanEdgesForGroup(groupId: string) {
  const [splits, settlements] = await Promise.all([
    prisma.transactionSplit.findMany({
      where: { groupId, voidedAt: null },
      select: {
        unifiedTransaction: {
          select: {
            userId: true,
            creditDebitType: true,
          },
        },
        participants: {
          select: {
            userId: true,
            shareAmountCents: true,
          },
        },
      },
    }),
    prisma.splitSettlement.findMany({
      where: { groupId },
      select: {
        payerUserId: true,
        recipientUserId: true,
        amountCents: true,
      },
    }),
  ]);

  return buildTransferPlanEdges({
    netPositions: computeMemberNetPositions({
      splits,
      settlements,
    }),
  });
}

describeIfDb("split settlements route", () => {
  beforeAll(async () => {
    const uniqueBase = Date.now() % 100000000;
    seed.ownerClerkId = `clerk_settlement_owner_${Date.now()}`;
    const memberClerkId = `clerk_settlement_member_${Date.now()}`;
    const outsiderClerkId = `clerk_settlement_outsider_${Date.now()}`;
    seed.outsiderClerkId = outsiderClerkId;
    seed.ownerCpf = buildUniqueCpf(uniqueBase + 111);
    seed.memberCpf = buildUniqueCpf(uniqueBase + 222);
    seed.outsiderCpf = buildUniqueCpf(uniqueBase + 333);

    const [owner, member, outsider] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seed.ownerClerkId,
          email: `owner-${Date.now()}@example.com`,
          cpf: seed.ownerCpf,
          name: "Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: memberClerkId,
          email: `member-${Date.now()}@example.com`,
          cpf: seed.memberCpf,
          name: "Ana",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: outsiderClerkId,
          email: `outsider-${Date.now()}@example.com`,
          cpf: seed.outsiderCpf,
          name: "Outsider",
        },
      }),
    ]);

    seed.ownerUserId = owner.id;
    seed.memberUserId = member.id;
    seed.outsiderUserId = outsider.id;

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo Settle",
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

    const eligibleTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX para Ana",
        transactionType: "PIX",
        partieCnpjCpf: `${seed.memberCpf.slice(0, 3)}.${seed.memberCpf.slice(3, 6)}.${seed.memberCpf.slice(6, 9)}-${seed.memberCpf.slice(9)}`,
      }),
    });
    seed.eligiblePixTxId = eligibleTx.id;

    const nonMemberTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX não membro",
        transactionType: "PIX",
        partieCnpjCpf: seed.outsiderCpf,
      }),
    });
    seed.nonMemberPixTxId = nonMemberTx.id;

    const pixLikeNameNonPixTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIXAR STORE",
        transactionType: "TED",
        partieCnpjCpf: seed.memberCpf,
      }),
    });
    seed.pixLikeNameNonPixTxId = pixLikeNameNonPixTx.id;

    const nonPixTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "TED para Ana",
        transactionType: "TED",
        partieCnpjCpf: seed.memberCpf,
      }),
    });
    seed.nonPixTxId = nonPixTx.id;

    const otherUserPixTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX do membro",
          transactionType: "PIX",
          partieCnpjCpf: seed.ownerCpf,
        }),
        userId: seed.memberUserId,
      },
    });
    seed.otherUserPixTxId = otherUserPixTx.id;

    const alreadyRegisteredTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX registrado",
        transactionType: "PIX",
        partieCnpjCpf: seed.memberCpf,
      }),
    });
    seed.alreadyRegisteredTxId = alreadyRegisteredTx.id;

    await prisma.splitSettlement.create({
      data: {
        groupId: seed.groupId,
        unifiedTransactionId: seed.alreadyRegisteredTxId,
        createdByUserId: seed.ownerUserId,
        payerUserId: seed.ownerUserId,
        recipientUserId: seed.memberUserId,
        amountCents: 8000,
      },
    });

    const debtTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `debt-tx-${Date.now()}-${Math.random()}`,
        transactionName: "Jantar do grupo",
        amount: 130,
        brazilianAmount: 130,
        currency: "BRL",
        transactionDate: new Date("2026-03-20T00:00:00.000Z"),
        transactionDateTime: new Date("2026-03-20T20:00:00.000Z"),
        creditDebitType: "DEBITO",
        userId: seed.memberUserId,
        monthYear: "2026-03",
        dayOfWeek: 5,
        amountAbs: 50,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
        transactionType: "PIX",
        partieCnpjCpf: seed.ownerCpf,
      },
    });
    seed.debtTransactionId = debtTransaction.id;

    const debtSplit = await prisma.transactionSplit.create({
      data: {
        unifiedTransactionId: debtTransaction.id,
        groupId: seed.groupId,
        createdByUserId: seed.memberUserId,
        participants: {
          create: [
            {
              userId: seed.memberUserId,
              shareBps: 0,
              shareAmountCents: 0,
            },
            {
              userId: seed.ownerUserId,
              shareBps: 10000,
              shareAmountCents: 13000,
            },
          ],
        },
      },
    });
    seed.debtSplitId = debtSplit.id;

    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
  });

  afterAll(async () => {
    await prisma.splitBalanceCheckpoint.deleteMany({
      where: { groupId: seed.groupId },
    });
    await prisma.splitSettlement.deleteMany({
      where: {
        groupId: seed.groupId,
      },
    });
    await prisma.transactionSplitParticipant.deleteMany({
      where: { transactionSplitId: seed.debtSplitId },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: seed.debtSplitId },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        id: {
          in: [
            seed.debtTransactionId,
            seed.eligiblePixTxId,
            seed.nonMemberPixTxId,
            seed.pixLikeNameNonPixTxId,
            seed.nonPixTxId,
            seed.alreadyRegisteredTxId,
            seed.otherUserPixTxId,
          ],
        },
      },
    });
    await prisma.splitGroupMember.deleteMany({
      where: { groupId: seed.groupId },
    });
    await prisma.splitGroup.deleteMany({ where: { id: seed.groupId } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [seed.ownerUserId, seed.memberUserId, seed.outsiderUserId],
        },
      },
    });
  });

  it("shows all outbound debit payment candidates within the candidate window in settlement eligibility", async () => {
    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    const ids = payload.data.map((item: { id: string }) => item.id);
    expect(ids).toContain(seed.eligiblePixTxId);
    expect(ids).toContain(seed.nonMemberPixTxId);
    expect(ids).toContain(seed.pixLikeNameNonPixTxId);
    expect(ids).toContain(seed.nonPixTxId);
    expect(payload.data[0]).not.toHaveProperty("recipientName");
  });

  it("excludes credit card transactions from settlement eligibility", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const creditCardTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Compra no cartao nao elegivel",
          transactionType: "OUTROS",
          partieCnpjCpf: seed.memberCpf,
        }),
        sourceType: "credit_card",
      },
    });

    try {
      const request = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      const ids = payload.data.map((item: { id: string }) => item.id);
      expect(ids).not.toContain(creditCardTx.id);
    } finally {
      await prisma.unifiedTransactions.deleteMany({
        where: { id: creditCardTx.id },
      });
    }
  });

  it("includes installment transactions in settlement eligibility", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const installmentTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX parcelado elegível",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        isInstallment: true,
      },
    });

    try {
      const request = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      const ids = payload.data.map((item: { id: string }) => item.id);
      expect(ids).toContain(installmentTx.id);
    } finally {
      await prisma.unifiedTransactions.deleteMany({
        where: { id: installmentTx.id },
      });
    }
  });

  it("uses a direct membership lookup for eligible view", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const findFirstSpy = jest.spyOn(prisma.splitGroupMember, "findFirst");
    const findManySpy = jest.spyOn(prisma.splitGroupMember, "findMany");

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");

    expect(response.status).toBe(200);
    expect(findFirstSpy).toHaveBeenCalledTimes(1);
    expect(findManySpy).not.toHaveBeenCalled();

    findFirstSpy.mockRestore();
    findManySpy.mockRestore();
  });

  it("rejects eligibility requests from non-members", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.outsiderClerkId });

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
  });

  it("excludes already-registered transactions from settlement eligibility", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    const ids = payload.data.map((item: { id: string }) => item.id);
    expect(ids).not.toContain(seed.alreadyRegisteredTxId);
  });

  it("keeps historical eligible settlements visible even when a checkpoint exists", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const checkpointAt = new Date("2026-02-01T10:00:00.000Z");
    const checkpoint = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seed.groupId,
        createdAt: checkpointAt,
      },
    });

    const postCheckpointTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX pós checkpoint",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionId: `tx-post-checkpoint-${Date.now()}-${Math.random()}`,
        transactionDate: new Date("2026-02-10T00:00:00.000Z"),
        transactionDateTime: new Date("2026-02-10T12:00:00.000Z"),
        monthYear: "2026-02",
        dayOfWeek: 2,
      },
    });

    try {
      const request = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      const ids = payload.data.map((item: { id: string }) => item.id);
      expect(ids).toContain(seed.eligiblePixTxId);
      expect(ids).toContain(seed.nonMemberPixTxId);
      expect(ids).toContain(postCheckpointTx.id);
    } finally {
      await prisma.unifiedTransactions.deleteMany({
        where: { id: postCheckpointTx.id },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: { id: checkpoint.id },
      });
    }
  });

  it("falls back to 90 days for settlement eligibility when no checkpoint exists", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const oldEligibleTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX velho demais",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionId: `tx-old-eligible-${Date.now()}-${Math.random()}`,
        transactionDate: new Date("2025-09-01T00:00:00.000Z"),
        transactionDateTime: new Date("2025-09-01T12:00:00.000Z"),
        monthYear: "2025-09",
        dayOfWeek: 1,
      },
    });

    try {
      const request = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      const ids = payload.data.map((item: { id: string }) => item.id);
      expect(ids).toContain(seed.eligiblePixTxId);
      expect(ids).toContain(seed.nonMemberPixTxId);
      expect(ids).not.toContain(oldEligibleTx.id);
    } finally {
      await prisma.unifiedTransactions.deleteMany({
        where: { id: oldEligibleTx.id },
      });
    }
  });

  it("returns persisted settlements for view=active", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=active`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(Array.isArray(payload.data)).toBe(true);
    expect(payload.data.length).toBeGreaterThanOrEqual(1);
  });

  it("filters active settlements by the latest checkpoint", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const oldTransaction = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX antes do checkpoint",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionId: `tx-before-checkpoint-${Date.now()}-${Math.random()}`,
        transactionDate: new Date("2026-02-10T00:00:00.000Z"),
        transactionDateTime: new Date("2026-02-10T12:00:00.000Z"),
        monthYear: "2026-02",
        dayOfWeek: 2,
      },
    });

    const oldSettlement = await prisma.splitSettlement.create({
      data: {
        groupId: seed.groupId,
        unifiedTransactionId: oldTransaction.id,
        createdByUserId: seed.ownerUserId,
        payerUserId: seed.ownerUserId,
        recipientUserId: seed.memberUserId,
        amountCents: 8000,
        createdAt: new Date("2026-02-11T10:00:00.000Z"),
      },
    });

    const checkpoint = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seed.groupId,
        createdAt: new Date("2026-03-01T12:00:00.000Z"),
      },
    });

    const activeTransaction = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX depois do checkpoint",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionId: `tx-after-checkpoint-${Date.now()}-${Math.random()}`,
        transactionDate: new Date("2026-03-05T00:00:00.000Z"),
        transactionDateTime: new Date("2026-03-05T12:00:00.000Z"),
        monthYear: "2026-03",
        dayOfWeek: 4,
      },
    });

    const activeSettlement = await prisma.splitSettlement.create({
      data: {
        groupId: seed.groupId,
        unifiedTransactionId: activeTransaction.id,
        createdByUserId: seed.ownerUserId,
        payerUserId: seed.ownerUserId,
        recipientUserId: seed.memberUserId,
        amountCents: 8000,
        createdAt: new Date("2026-03-06T10:00:00.000Z"),
      },
    });

    try {
      const request = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=active`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      const ids = payload.data.map((item: { id: string }) => item.id);
      expect(ids).not.toContain(oldSettlement.id);
      expect(ids).toContain(activeSettlement.id);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { id: { in: [oldSettlement.id, activeSettlement.id] } },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: { id: checkpoint.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [oldTransaction.id, activeTransaction.id] } },
      });
    }
  });

  it("returns historical settlements for a checkpoint range", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const olderCheckpointAt = new Date("2026-03-02T10:00:00.000Z");
    const newestCheckpointAt = new Date("2026-03-08T10:00:00.000Z");

    const checkpoint = await prisma.splitBalanceCheckpoint.createMany({
      data: [
        {
          groupId: seed.groupId,
          createdAt: olderCheckpointAt,
        },
        {
          groupId: seed.groupId,
          createdAt: newestCheckpointAt,
        },
      ],
    });

    const historicalTransaction = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX histórico entre checkpoints",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionId: `tx-history-range-${Date.now()}-${Math.random()}`,
        transactionDate: new Date("2026-03-05T00:00:00.000Z"),
        transactionDateTime: new Date("2026-03-05T12:00:00.000Z"),
        monthYear: "2026-03",
        dayOfWeek: 4,
      },
    });

    const historicalSettlement = await prisma.splitSettlement.create({
      data: {
        groupId: seed.groupId,
        unifiedTransactionId: historicalTransaction.id,
        createdByUserId: seed.ownerUserId,
        payerUserId: seed.ownerUserId,
        recipientUserId: seed.memberUserId,
        amountCents: 8000,
        createdAt: new Date("2026-03-06T10:00:00.000Z"),
      },
    });

    try {
      const request = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=history&historyEndAt=${encodeURIComponent(
          newestCheckpointAt.toISOString()
        )}&historyStartAfter=${encodeURIComponent(
          olderCheckpointAt.toISOString()
        )}`
      );
      const response = await GET(request);
      if (!response) throw new Error("No response from GET");
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      expect(payload.data.map((item: { id: string }) => item.id)).toContain(
        historicalSettlement.id
      );
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { id: historicalSettlement.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: historicalTransaction.id },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: {
          groupId: seed.groupId,
          createdAt: { in: [olderCheckpointAt, newestCheckpointAt] },
        },
      });
      expect(checkpoint.count).toBe(2);
    }
  });

  it("rejects history range with historyStartAfter and no historyEndAt", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=history&historyStartAfter=${encodeURIComponent(
        new Date("2026-03-01T00:00:00.000Z").toISOString()
      )}`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error).toContain("historyStartAfter");
  });

  it("rejects view=active requests from non-members", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.outsiderClerkId });

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=active`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
  });

  it("rejects view=full for settlements after the rename", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=full`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Parâmetros inválidos",
    });
  });

  it("accepts outbound debit transfers even without PIX-specific structured fields", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(25000);
    const outboundTransferTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Transferência enviada sem PIX estruturado",
          transactionType: "TED",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionType: null,
        paymentType: null,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: outboundTransferTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.unifiedTransactionId).toBe(outboundTransferTx.id);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: outboundTransferTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [outboundTransferTx.id, debtTransactionId] } },
      });
    }
  });

  it("requires recipientUserId when creating a settlement", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.eligiblePixTxId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
  });

  it("rejects settlement creation with non-active recipient user", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.eligiblePixTxId,
        recipientUserId: seed.outsiderUserId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe("INVALID_SETTLEMENT");
  });

  it("checks active membership before settlement create", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const findFirstSpy = jest.spyOn(prisma.splitGroupMember, "findFirst");
    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(25000);
    const outboundTransferTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Transferência enviada sem detector PIX",
          transactionType: "TED",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionType: null,
        paymentType: null,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: outboundTransferTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");

      expect(response.status).toBe(201);
      expect(findFirstSpy).toHaveBeenCalledTimes(1);
    } finally {
      findFirstSpy.mockRestore();
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: outboundTransferTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [outboundTransferTx.id, debtTransactionId] } },
      });
    }
  });

  it("rejects settlement creation from non-members", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.outsiderClerkId });

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.eligiblePixTxId,
        recipientUserId: seed.memberUserId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe("FORBIDDEN");
  });

  it("rejects settlement creation for a transaction owned by another user", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.otherUserPixTxId,
        recipientUserId: seed.memberUserId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.success).toBe(false);
  });

  it("creates settlement using manual recipient selection even when CPF does not match a member", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(22000);
    const manualRecipientTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX manual sem match de CPF",
        transactionType: "PIX",
        partieCnpjCpf: seed.outsiderCpf,
      }),
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: manualRecipientTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.unifiedTransactionId).toBe(manualRecipientTx.id);
      expect(payload.data.recipientName).toBe("Ana");
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: manualRecipientTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [manualRecipientTx.id, debtTransactionId] } },
      });
    }
  });

  it("accepts PIX via paymentType when transactionType is null", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(25000);

    const paymentTypePixTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX via paymentType",
          transactionType: "OUTROS",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionType: null,
        paymentType: "PIX",
      },
    });

    try {
      const eligibleRequest = new NextRequest(
        `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
      );
      const eligibleResponse = await GET(eligibleRequest);
      if (!eligibleResponse) throw new Error("No response from GET");
      const eligiblePayload = await eligibleResponse.json();

      expect(eligibleResponse.status).toBe(200);
      expect(eligiblePayload.success).toBe(true);
      expect(
        eligiblePayload.data.some(
          (item: { id: string }) => item.id === paymentTypePixTx.id
        )
      ).toBe(true);

      const createRequest = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: paymentTypePixTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const createResponse = await POST(createRequest);
      if (!createResponse) throw new Error("No response from POST");
      const createPayload = await createResponse.json();

      expect(createResponse.status).toBe(201);
      expect(createPayload.success).toBe(true);
      expect(createPayload.data.unifiedTransactionId).toBe(paymentTypePixTx.id);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: paymentTypePixTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [paymentTypePixTx.id, debtTransactionId] } },
      });
    }
  });

  it("rejects duplicate settlement creation for same transaction", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.alreadyRegisteredTxId,
        recipientUserId: seed.memberUserId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.success).toBe(false);
  });

  it("rejects settlement creation for a transaction already used in a split", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const splitBackedTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX já usado em item",
        transactionType: "PIX",
        partieCnpjCpf: seed.memberCpf,
      }),
    });

    const split = await prisma.transactionSplit.create({
      data: {
        unifiedTransactionId: splitBackedTx.id,
        groupId: seed.groupId,
        createdByUserId: seed.ownerUserId,
        participants: {
          create: [
            {
              userId: seed.ownerUserId,
              shareBps: 0,
              shareAmountCents: 0,
            },
            {
              userId: seed.memberUserId,
              shareBps: 10000,
              shareAmountCents: 8000,
            },
          ],
        },
      },
    });

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: splitBackedTx.id,
        recipientUserId: seed.memberUserId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe("INVALID_SETTLEMENT");

    await prisma.transactionSplitParticipant.deleteMany({
      where: { transactionSplitId: split.id },
    });
    await prisma.transactionSplit.delete({ where: { id: split.id } });
    await prisma.unifiedTransactions.delete({
      where: { id: splitBackedTx.id },
    });
  });

  it("rejects settlement creation for credit card transactions", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(12000);
    const creditCardTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Pagamento cartão não elegível",
          transactionType: "OUTROS",
          partieCnpjCpf: seed.memberCpf,
        }),
        sourceType: "credit_card",
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: creditCardTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_SETTLEMENT");
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: creditCardTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [creditCardTx.id, debtTransactionId] } },
      });
    }
  });

  it("creates settlement for installment transactions", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(12000);
    const installmentTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX parcelado não elegível",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        isInstallment: true,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: installmentTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.unifiedTransactionId).toBe(installmentTx.id);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: installmentTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [installmentTx.id, debtTransactionId] } },
      });
    }
  });

  it("rejects settlement creation for bill payment transactions", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(12000);
    const billPaymentTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Pagamento de conta não elegível",
          transactionType: "PAGAMENTO",
          partieCnpjCpf: seed.memberCpf,
        }),
        isBillPayment: true,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: billPaymentTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_SETTLEMENT");
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: billPaymentTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [billPaymentTx.id, debtTransactionId] } },
      });
    }
  });

  it("rejects settlement creation for investment transactions", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(12000);
    const investmentTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Investimento não elegível",
          transactionType: "INVESTIMENTO",
          partieCnpjCpf: seed.memberCpf,
        }),
        isInvestment: true,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: investmentTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_SETTLEMENT");
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: investmentTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [investmentTx.id, debtTransactionId] } },
      });
    }
  });

  it("persists the full settlement amount and keeps the active window open when payment exceeds debt", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(30000);
    const settlementTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX para persistência de valor cheio",
        transactionType: "PIX",
        partieCnpjCpf: seed.outsiderCpf,
      }),
    });
    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: settlementTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.amount).toBe(80);
      expect(payload.data.amountCents).toBe(8000);
      expect(payload.data.ignoredAmountCents).toBe(0);
      expect(payload.data.direction).toBe("OUTGOING");
      expect(payload.data.counterpartyName).toBe("Ana");

      const persistedSettlement = await prisma.splitSettlement.findUnique({
        where: { unifiedTransactionId: settlementTx.id },
        select: { amountCents: true },
      });
      expect(persistedSettlement?.amountCents).toBe(8000);

      const checkpointCount = await prisma.splitBalanceCheckpoint.count({
        where: { groupId: seed.groupId },
      });
      expect(checkpointCount).toBe(0);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: settlementTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [settlementTx.id, debtTransactionId] } },
      });
    }
  });

  it("rolls back every newer checkpoint when registering a historical settlement transaction", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const maybeCreateCheckpointSpy = jest.spyOn(
      splitBalanceCheckpoints,
      "maybeCreateSplitBalanceCheckpoint"
    );

    const balancingDebtTx = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `debt-rollback-tx-${Date.now()}-${Math.random()}`,
        transactionName: "Despesa para saldo rollback",
        amount: 220,
        brazilianAmount: 220,
        currency: "BRL",
        transactionDate: new Date("2026-01-15T00:00:00.000Z"),
        transactionDateTime: new Date("2026-01-15T12:00:00.000Z"),
        creditDebitType: "DEBITO",
        userId: seed.memberUserId,
        monthYear: "2026-01",
        dayOfWeek: 4,
        amountAbs: 220,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
        transactionType: "PIX",
        partieCnpjCpf: seed.ownerCpf,
      },
    });
    const balancingDebtSplit = await prisma.transactionSplit.create({
      data: {
        unifiedTransactionId: balancingDebtTx.id,
        groupId: seed.groupId,
        createdByUserId: seed.memberUserId,
        participants: {
          create: [
            {
              userId: seed.memberUserId,
              shareBps: 0,
              shareAmountCents: 0,
            },
            {
              userId: seed.ownerUserId,
              shareBps: 10000,
              shareAmountCents: 22000,
            },
          ],
        },
      },
    });

    const historicalTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX histórico para rollback",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        transactionId: `tx-historical-settlement-${Date.now()}-${Math.random()}`,
        transactionDate: new Date("2026-01-10T00:00:00.000Z"),
        transactionDateTime: new Date("2026-01-10T12:00:00.000Z"),
        monthYear: "2026-01",
        dayOfWeek: 5,
      },
    });

    const remainingCheckpoint = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seed.groupId,
        createdAt: new Date("2026-01-08T10:00:00.000Z"),
      },
    });
    const removedCheckpointA = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seed.groupId,
        createdAt: new Date("2026-01-12T10:00:00.000Z"),
      },
    });
    const removedCheckpointB = await prisma.splitBalanceCheckpoint.create({
      data: {
        groupId: seed.groupId,
        createdAt: new Date("2026-01-18T10:00:00.000Z"),
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: historicalTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);

      const checkpoints = await prisma.splitBalanceCheckpoint.findMany({
        where: { groupId: seed.groupId },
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
      expect(maybeCreateCheckpointSpy).toHaveBeenCalled();
      const maybeCreatePayload =
        maybeCreateCheckpointSpy.mock.calls.at(-1)?.[0] ?? null;
      expect(maybeCreatePayload?.activeWindowCreatedAfter?.toISOString()).toBe(
        remainingCheckpoint.createdAt.toISOString()
      );
    } finally {
      maybeCreateCheckpointSpy.mockRestore();
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: historicalTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: balancingDebtSplit.id },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: balancingDebtSplit.id },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: {
          groupId: seed.groupId,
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
        where: { id: { in: [historicalTx.id, balancingDebtTx.id] } },
      });
    }
  });

  it("rejects settlement creation when the recipient has no active-window debt", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const noDebtMember = await prisma.user.create({
      data: {
        clerkId: `clerk_settlement_no_debt_${Date.now()}`,
        email: `no-debt-${Date.now()}@example.com`,
        cpf: buildUniqueCpf((Date.now() % 100000000) + 444),
        name: "No Debt",
      },
    });
    const noDebtMembership = await prisma.splitGroupMember.create({
      data: {
        groupId: seed.groupId,
        userId: noDebtMember.id,
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
      },
    });

    const noDebtTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX sem saldo pendente",
        transactionType: "PIX",
        partieCnpjCpf: seed.outsiderCpf,
      }),
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: noDebtTx.id,
            recipientUserId: noDebtMember.id,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(422);
      expect(payload.success).toBe(false);
      expect(payload.code).toBe("INVALID_SETTLEMENT");
    } finally {
      await prisma.unifiedTransactions.deleteMany({
        where: { id: noDebtTx.id },
      });
      await prisma.splitGroupMember.deleteMany({
        where: { id: noDebtMembership.id },
      });
      await prisma.user.deleteMany({ where: { id: noDebtMember.id } });
    }
  });

  it("creates a checkpoint when settlement amount exactly matches outstanding balance", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(3000);
    const transfersBeforePost = await getTransferPlanEdgesForGroup(
      seed.groupId
    );
    const ownerPayableTransfer = transfersBeforePost.find(
      transfer =>
        transfer.payerUserId === seed.ownerUserId &&
        transfer.recipientUserId === seed.memberUserId
    );
    expect(ownerPayableTransfer?.amountCents).toBeGreaterThan(0);
    const exactAmountCents = ownerPayableTransfer?.amountCents ?? 0;
    const exactAmount = exactAmountCents / 100;
    const exactSettlementTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX exatamente igual ao saldo",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        amount: exactAmount,
        brazilianAmount: exactAmount,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: exactSettlementTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.amountCents).toBe(exactAmountCents);
      expect(payload.data.direction).toBe("OUTGOING");

      const transfersAfterPost = await getTransferPlanEdgesForGroup(
        seed.groupId
      );
      expect(transfersAfterPost).toEqual([]);

      const checkpointCount = await prisma.splitBalanceCheckpoint.count({
        where: { groupId: seed.groupId },
      });
      expect(checkpointCount).toBe(1);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: exactSettlementTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.splitBalanceCheckpoint.deleteMany({
        where: { groupId: seed.groupId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [exactSettlementTx.id, debtTransactionId] } },
      });
    }
  });

  it("accepts settlement creation when transaction amount exceeds outstanding balance", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const { debtSplitId, debtTransactionId } =
      await createOwnerDebtToMember(3000);
    const transfersBeforePost = await getTransferPlanEdgesForGroup(
      seed.groupId
    );
    const ownerPayableTransfer = transfersBeforePost.find(
      transfer =>
        transfer.payerUserId === seed.ownerUserId &&
        transfer.recipientUserId === seed.memberUserId
    );
    expect(ownerPayableTransfer?.amountCents).toBeGreaterThan(0);
    const overpayAmountCents = 50000;
    const expectedResidualCents =
      overpayAmountCents - (ownerPayableTransfer?.amountCents ?? 0);
    const overpayTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX acima do saldo",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        amount: overpayAmountCents / 100,
        brazilianAmount: overpayAmountCents / 100,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: overpayTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);
      expect(payload.data.amount).toBe(500);
      expect(payload.data.amountCents).toBe(overpayAmountCents);
      expect(payload.data.direction).toBe("OUTGOING");

      const persistedSettlement = await prisma.splitSettlement.findUnique({
        where: { unifiedTransactionId: overpayTx.id },
      });
      expect(persistedSettlement?.amountCents).toBe(overpayAmountCents);

      const transfers = await getTransferPlanEdgesForGroup(seed.groupId);

      expect(transfers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            payerUserId: seed.memberUserId,
            recipientUserId: seed.ownerUserId,
            amountCents: expectedResidualCents,
          }),
        ])
      );

      const checkpointCount = await prisma.splitBalanceCheckpoint.count({
        where: { groupId: seed.groupId },
      });
      expect(checkpointCount).toBe(0);
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: overpayTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: debtSplitId },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: debtSplitId },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: { id: { in: [overpayTx.id, debtTransactionId] } },
      });
    }
  });

  it("reroutes overpayment balances across active groups with more than two members", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const thirdMember = await prisma.user.create({
      data: {
        clerkId: `clerk_settlement_third_${Date.now()}`,
        email: `third-${Date.now()}@example.com`,
        cpf: buildUniqueCpf((Date.now() % 100000000) + 555),
        name: "Bia",
      },
    });
    const thirdMembership = await prisma.splitGroupMember.create({
      data: {
        groupId: seed.groupId,
        userId: thirdMember.id,
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
      },
    });
    const ownerPaidForThirdTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "Despesa para terceiro membro",
          transactionType: "PIX",
          partieCnpjCpf: thirdMember.cpf ?? seed.outsiderCpf,
        }),
        amount: 10,
        brazilianAmount: 10,
      },
    });
    const ownerPaidForThirdSplit = await prisma.transactionSplit.create({
      data: {
        unifiedTransactionId: ownerPaidForThirdTx.id,
        groupId: seed.groupId,
        createdByUserId: seed.ownerUserId,
        participants: {
          create: [
            {
              userId: seed.ownerUserId,
              shareBps: 0,
              shareAmountCents: 0,
            },
            {
              userId: thirdMember.id,
              shareBps: 10000,
              shareAmountCents: 1000,
            },
          ],
        },
      },
    });
    const transfersBeforePost = await getTransferPlanEdgesForGroup(
      seed.groupId
    );
    const ownerPayableTransfer = transfersBeforePost.find(
      transfer =>
        transfer.payerUserId === seed.ownerUserId &&
        transfer.recipientUserId === seed.memberUserId
    );
    expect(ownerPayableTransfer?.amountCents).toBeGreaterThan(0);
    expect(transfersBeforePost).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          payerUserId: thirdMember.id,
          recipientUserId: seed.memberUserId,
          amountCents: 1000,
        }),
      ])
    );
    const overpayAmountCents = (ownerPayableTransfer?.amountCents ?? 0) + 10000;
    const multiMemberOverpayTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX acima do saldo multi membro",
          transactionType: "PIX",
          partieCnpjCpf: seed.memberCpf,
        }),
        amount: overpayAmountCents / 100,
        brazilianAmount: overpayAmountCents / 100,
      },
    });

    try {
      const request = new NextRequest(
        "http://localhost/api/split-settlements",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: seed.groupId,
            unifiedTransactionId: multiMemberOverpayTx.id,
            recipientUserId: seed.memberUserId,
          }),
        }
      );
      const response = await POST(request);
      if (!response) throw new Error("No response from POST");
      const payload = await response.json();

      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);

      const transfersAfterPost = await getTransferPlanEdgesForGroup(
        seed.groupId
      );
      expect(transfersAfterPost).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            payerUserId: seed.memberUserId,
            recipientUserId: seed.ownerUserId,
            amountCents: 9000,
          }),
          expect.objectContaining({
            payerUserId: thirdMember.id,
            recipientUserId: seed.ownerUserId,
            amountCents: 1000,
          }),
        ])
      );
    } finally {
      await prisma.splitSettlement.deleteMany({
        where: { unifiedTransactionId: multiMemberOverpayTx.id },
      });
      await prisma.transactionSplitParticipant.deleteMany({
        where: { transactionSplitId: ownerPaidForThirdSplit.id },
      });
      await prisma.transactionSplit.deleteMany({
        where: { id: ownerPaidForThirdSplit.id },
      });
      await prisma.unifiedTransactions.deleteMany({
        where: {
          id: { in: [multiMemberOverpayTx.id, ownerPaidForThirdTx.id] },
        },
      });
      await prisma.splitGroupMember.deleteMany({
        where: { id: thirdMembership.id },
      });
      await prisma.user.deleteMany({ where: { id: thirdMember.id } });
    }
  });

  it("rate limits settlement creation per user and group", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const existingRecentSettlementCount = await prisma.splitSettlement.count({
      where: {
        createdByUserId: seed.ownerUserId,
        groupId: seed.groupId,
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      },
    });
    const settlementsNeededToReachLimit = Math.max(
      0,
      8 - existingRecentSettlementCount
    );

    const recentTransactions = await Promise.all(
      Array.from({ length: settlementsNeededToReachLimit }, (_, index) =>
        prisma.unifiedTransactions.create({
          data: baseTxData({
            transactionName: `PIX limite ${index}`,
            transactionType: "PIX",
            partieCnpjCpf: seed.memberCpf,
          }),
        })
      )
    );

    const recentSettlements = await Promise.all(
      recentTransactions.map((transaction, index) =>
        prisma.splitSettlement.create({
          data: {
            groupId: seed.groupId,
            unifiedTransactionId: transaction.id,
            createdByUserId: seed.ownerUserId,
            payerUserId: seed.ownerUserId,
            recipientUserId: seed.memberUserId,
            amountCents: 1000 + index,
          },
        })
      )
    );

    const extraPixTransaction = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX extra para Ana",
        transactionType: "PIX",
        partieCnpjCpf: seed.memberCpf,
      }),
    });

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: extraPixTransaction.id,
        recipientUserId: seed.memberUserId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(429);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe("RATE_LIMIT");
    expect(payload.error).toBe(
      "Limite de pagamentos registrados atingido. Tente novamente em alguns minutos"
    );

    await prisma.splitSettlement.deleteMany({
      where: {
        id: {
          in: recentSettlements.map(settlement => settlement.id),
        },
      },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        id: {
          in: [
            ...recentTransactions.map(transaction => transaction.id),
            extraPixTransaction.id,
          ],
        },
      },
    });
  });
});
