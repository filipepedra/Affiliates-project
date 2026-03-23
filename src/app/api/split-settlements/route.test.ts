/** @jest-environment node */

import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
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

function baseTxData(overrides: {
  transactionName: string;
  transactionType: string;
  partieCnpjCpf: string;
}) {
  return {
    sourceType: "TEST",
    transactionId: `tx-${Date.now()}-${Math.random()}`,
    transactionName: overrides.transactionName,
    amount: 80,
    brazilianAmount: 80,
    currency: "BRL",
    transactionDate: new Date("2026-01-10T00:00:00.000Z"),
    transactionDateTime: new Date("2026-01-10T14:00:00.000Z"),
    creditDebitType: "DEBITO" as const,
    userId: seed.ownerUserId,
    monthYear: "2026-01",
    dayOfWeek: 6,
    amountAbs: 80,
    isInstallment: false,
    isBillPayment: false,
    isInvestment: false,
    transactionType: overrides.transactionType,
    partieCnpjCpf: overrides.partieCnpjCpf,
  };
}

describeIfDb("split settlements route", () => {
  beforeAll(async () => {
    seed.ownerClerkId = `clerk_settlement_owner_${Date.now()}`;
    const memberClerkId = `clerk_settlement_member_${Date.now()}`;
    const outsiderClerkId = `clerk_settlement_outsider_${Date.now()}`;
    seed.outsiderClerkId = outsiderClerkId;

    const [owner, member, outsider] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seed.ownerClerkId,
          email: `owner-${Date.now()}@example.com`,
          cpf: "11111111111",
          name: "Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: memberClerkId,
          email: `member-${Date.now()}@example.com`,
          cpf: "22222222222",
          name: "Ana",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: outsiderClerkId,
          email: `outsider-${Date.now()}@example.com`,
          cpf: "33333333333",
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
        partieCnpjCpf: "222.222.222-22",
      }),
    });
    seed.eligiblePixTxId = eligibleTx.id;

    const nonMemberTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX não membro",
        transactionType: "PIX",
        partieCnpjCpf: "33333333333",
      }),
    });
    seed.nonMemberPixTxId = nonMemberTx.id;

    const pixLikeNameNonPixTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIXAR STORE",
        transactionType: "TED",
        partieCnpjCpf: "22222222222",
      }),
    });
    seed.pixLikeNameNonPixTxId = pixLikeNameNonPixTx.id;

    const nonPixTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "TED para Ana",
        transactionType: "TED",
        partieCnpjCpf: "22222222222",
      }),
    });
    seed.nonPixTxId = nonPixTx.id;

    const otherUserPixTx = await prisma.unifiedTransactions.create({
      data: {
        ...baseTxData({
          transactionName: "PIX do membro",
          transactionType: "PIX",
          partieCnpjCpf: "11111111111",
        }),
        userId: seed.memberUserId,
      },
    });
    seed.otherUserPixTxId = otherUserPixTx.id;

    const alreadyRegisteredTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "PIX registrado",
        transactionType: "PIX",
        partieCnpjCpf: "22222222222",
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
        partieCnpjCpf: "11111111111",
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
    await prisma.splitGroupMember.deleteMany({ where: { groupId: seed.groupId } });
    await prisma.splitGroup.deleteMany({ where: { id: seed.groupId } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [seed.ownerUserId, seed.memberUserId, seed.outsiderUserId],
        },
      },
    });
  });

  it("shows only outbound PIX sent to active members in settlement eligibility", async () => {
    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].id).toBe(seed.eligiblePixTxId);
  });

  it("uses one active-members lookup for eligible view without separate membership query", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const findFirstSpy = jest.spyOn(prisma.splitGroupMember, "findFirst");
    const findManySpy = jest.spyOn(prisma.splitGroupMember, "findMany");

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");

    expect(response.status).toBe(200);
    expect(findFirstSpy).not.toHaveBeenCalled();
    expect(findManySpy).toHaveBeenCalledTimes(1);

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

  it("returns persisted settlements for view=full", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=full`
    );
    const response = await GET(request);
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(Array.isArray(payload.data)).toBe(true);
    expect(payload.data.length).toBeGreaterThanOrEqual(1);
  });

  it("rejects non-PIX transactions for settlement creation", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.nonPixTxId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
  });

  it("uses one active-members lookup for settlement create without separate membership query", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const findFirstSpy = jest.spyOn(prisma.splitGroupMember, "findFirst");
    const findManySpy = jest.spyOn(prisma.splitGroupMember, "findMany");

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.nonPixTxId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");

    expect(response.status).toBe(400);
    expect(findFirstSpy).not.toHaveBeenCalled();
    expect(findManySpy).toHaveBeenCalledTimes(1);

    findFirstSpy.mockRestore();
    findManySpy.mockRestore();
  });

  it("rejects settlement creation from non-members", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.outsiderClerkId });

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

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
  });

  it("rejects settlement creation for a transaction owned by another user", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.otherUserPixTxId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.success).toBe(false);
  });

  it("rejects duplicate settlement creation for same transaction", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.alreadyRegisteredTxId,
      }),
    });
    const response = await POST(request);
    if (!response) throw new Error("No response from POST");
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.success).toBe(false);
  });

  it("caps the applied settlement amount to the active-window debt and reports ignored excess", async () => {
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

    expect(response.status).toBe(201);
    expect(payload.success).toBe(true);
    expect(payload.data.amount).toBe(80);
    expect(payload.data.amountCents).toBe(5000);
    expect(payload.data.ignoredAmountCents).toBe(3000);

    const persistedSettlement = await prisma.splitSettlement.findUnique({
      where: { unifiedTransactionId: seed.eligiblePixTxId },
      select: { amountCents: true },
    });
    expect(persistedSettlement?.amountCents).toBe(5000);
  });

  it("rate limits settlement creation per user and group", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });

    const recentTransactions = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        prisma.unifiedTransactions.create({
          data: baseTxData({
            transactionName: `PIX limite ${index}`,
            transactionType: "PIX",
            partieCnpjCpf: "22222222222",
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
        partieCnpjCpf: "22222222222",
      }),
    });

    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: extraPixTransaction.id,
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
          in: [...recentTransactions.map(transaction => transaction.id), extraPixTransaction.id],
        },
      },
    });
  });
});
