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

type Seed = {
  ownerUserId: string;
  memberUserId: string;
  outsiderUserId: string;
  ownerClerkId: string;
  groupId: string;
  eligiblePixTxId: string;
  nonMemberPixTxId: string;
  nonPixTxId: string;
  alreadyRegisteredTxId: string;
};

const seed: Seed = {
  ownerUserId: "",
  memberUserId: "",
  outsiderUserId: "",
  ownerClerkId: "",
  groupId: "",
  eligiblePixTxId: "",
  nonMemberPixTxId: "",
  nonPixTxId: "",
  alreadyRegisteredTxId: "",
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

    const nonPixTx = await prisma.unifiedTransactions.create({
      data: baseTxData({
        transactionName: "TED para Ana",
        transactionType: "TED",
        partieCnpjCpf: "22222222222",
      }),
    });
    seed.nonPixTxId = nonPixTx.id;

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

    (auth as jest.Mock).mockResolvedValue({ userId: seed.ownerClerkId });
  });

  afterAll(async () => {
    await prisma.splitSettlement.deleteMany({
      where: {
        groupId: seed.groupId,
      },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: {
        id: {
          in: [
            seed.eligiblePixTxId,
            seed.nonMemberPixTxId,
            seed.nonPixTxId,
            seed.alreadyRegisteredTxId,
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
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].id).toBe(seed.eligiblePixTxId);
  });

  it("excludes already-registered transactions from settlement eligibility", async () => {
    const request = new NextRequest(
      `http://localhost/api/split-settlements?groupId=${seed.groupId}&view=eligible`
    );
    const response = await GET(request);
    const payload = await response.json();

    const ids = payload.data.map((item: { id: string }) => item.id);
    expect(ids).not.toContain(seed.alreadyRegisteredTxId);
  });

  it("rejects non-PIX transactions for settlement creation", async () => {
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.nonPixTxId,
      }),
    });
    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
  });

  it("rejects duplicate settlement creation for same transaction", async () => {
    const request = new NextRequest("http://localhost/api/split-settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: seed.groupId,
        unifiedTransactionId: seed.alreadyRegisteredTxId,
      }),
    });
    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.success).toBe(false);
  });
});
