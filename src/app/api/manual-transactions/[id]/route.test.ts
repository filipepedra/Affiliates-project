/** @jest-environment node */

import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { DELETE, GET, PATCH } from "./route";
import { prisma } from "@/lib/prisma";
import { describeIfDb } from "@/test/db-test-helpers";
import { createManualTransaction } from "@/lib/manual-transactions";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.setTimeout(process.env.RUN_DB_TESTS === "true" ? 120000 : 20000);

type SeedContext = {
  userId: string;
  clerkId: string;
  otherUserId: string;
  otherClerkId: string;
};

const seedContext: SeedContext = {
  userId: "",
  clerkId: "",
  otherUserId: "",
  otherClerkId: "",
};

async function countSyncJobsForUser(userId: string) {
  return prisma.syncJob.count({ where: { userId } });
}

describeIfDb("manual transaction detail route", () => {
  beforeAll(async () => {
    seedContext.clerkId = `clerk_manual_detail_${Date.now()}`;
    seedContext.otherClerkId = `clerk_manual_detail_other_${Date.now()}`;

    const [user, otherUser] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.clerkId,
          email: `manual-detail-${Date.now()}@example.com`,
          cpf: `666666666${Math.floor(Math.random() * 1000)}`,
          name: "Manual Detail Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seedContext.otherClerkId,
          email: `manual-detail-other-${Date.now()}@example.com`,
          cpf: `777777777${Math.floor(Math.random() * 1000)}`,
          name: "Manual Detail Other",
        },
      }),
    ]);

    seedContext.userId = user.id;
    seedContext.otherUserId = otherUser.id;
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.clerkId });

    await prisma.unifiedTransactions.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.otherUserId] },
        sourceType: "manual",
      },
    });
    await prisma.manualTransaction.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.otherUserId] },
      },
    });
  });

  afterAll(async () => {
    await prisma.unifiedTransactions.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.otherUserId] },
        sourceType: "manual",
      },
    });
    await prisma.manualTransaction.deleteMany({
      where: {
        userId: { in: [seedContext.userId, seedContext.otherUserId] },
      },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [seedContext.userId, seedContext.otherUserId] },
      },
    });
  });

  it("returns the manual transaction for the owner and hides other users records", async () => {
    const transaction = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 45,
        dateTime: new Date("2025-12-05T14:00:00.000Z"),
        description: "Despesa visível",
        category: "Compras",
      },
    });

    const ownerResponse = await GET(new NextRequest("http://localhost"), {
      params: { id: transaction.id },
    });
    if (!ownerResponse) {
      throw new Error("Expected response to be defined");
    }
    const ownerPayload = await ownerResponse.json();

    expect(ownerResponse.status).toBe(200);
    expect(ownerPayload.data.id).toBe(transaction.id);

    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.otherClerkId });
    const otherUserResponse = await GET(new NextRequest("http://localhost"), {
      params: { id: transaction.id },
    });
    if (!otherUserResponse) {
      throw new Error("Expected response to be defined");
    }
    const otherUserPayload = await otherUserResponse.json();

    expect(otherUserResponse.status).toBe(404);
    expect(otherUserPayload.error).toBe("Transação manual não encontrada");
  });

  it("updates the manual transaction and its unified projection without async side effects", async () => {
    const transaction = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 12.5,
        dateTime: new Date("2025-12-06T10:00:00.000Z"),
        description: "Despesa antiga",
        category: "Compras",
      },
    });
    const syncJobCountBefore = await countSyncJobsForUser(seedContext.userId);

    const response = await PATCH(
      new NextRequest("http://localhost", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "income",
          amount: 99.9,
          description: "Receita atualizada",
          category: "Rendimentos",
          dateTime: "2025-12-07T08:00:00.000Z",
        }),
      }),
      {
        params: { id: transaction.id },
      }
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data).toMatchObject({
      id: transaction.id,
      type: "income",
      amount: 99.9,
      description: "Receita atualizada",
      category: "Rendimentos",
    });

    const manualRecord = await prisma.manualTransaction.findUnique({
      where: { id: transaction.id },
    });
    expect(manualRecord).toMatchObject({
      creditDebitType: "CREDITO",
      amount: 99.9,
      description: "Receita atualizada",
      category: "Rendimentos",
    });

    const unifiedProjection = await prisma.unifiedTransactions.findUnique({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
    });
    expect(unifiedProjection).toMatchObject({
      transactionName: "Receita atualizada",
      creditDebitType: "CREDITO",
      transactionType: "MANUAL",
      amount: 99.9,
      sourceType: "manual",
      category: "Rendimentos",
    });

    const syncJobCountAfter = await countSyncJobsForUser(seedContext.userId);
    expect(syncJobCountAfter).toBe(syncJobCountBefore);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("soft deletes the manual transaction and removes the unified projection", async () => {
    const transaction = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 17,
        dateTime: new Date("2025-12-08T10:00:00.000Z"),
        description: "Despesa para remover",
        category: "Compras",
      },
    });
    const syncJobCountBefore = await countSyncJobsForUser(seedContext.userId);

    const response = await DELETE(new NextRequest("http://localhost"), {
      params: { id: transaction.id },
    });
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      data: { id: transaction.id },
    });

    const manualRecord = await prisma.manualTransaction.findUnique({
      where: { id: transaction.id },
      select: { deletedAt: true },
    });
    expect(manualRecord?.deletedAt).toBeInstanceOf(Date);

    const unifiedProjection = await prisma.unifiedTransactions.findUnique({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
    });
    expect(unifiedProjection).toBeNull();

    const syncJobCountAfter = await countSyncJobsForUser(seedContext.userId);
    expect(syncJobCountAfter).toBe(syncJobCountBefore);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
