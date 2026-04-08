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

function buildUniqueCpf(prefix: string) {
  return `${prefix}${Date.now().toString()}`.slice(0, 11);
}

async function countSyncJobsForUser(userId: string) {
  return prisma.syncJob.count({ where: { userId } });
}

async function cleanupSplitArtifacts() {
  await prisma.transactionSplitParticipant.deleteMany({
    where: {
      transactionSplit: {
        createdByUserId: { in: [seedContext.userId, seedContext.otherUserId] },
      },
    },
  });
  await prisma.transactionSplit.deleteMany({
    where: {
      createdByUserId: { in: [seedContext.userId, seedContext.otherUserId] },
    },
  });
  await prisma.splitSettlement.deleteMany({
    where: {
      createdByUserId: { in: [seedContext.userId, seedContext.otherUserId] },
    },
  });
  await prisma.splitGroup.deleteMany({
    where: {
      createdByUserId: { in: [seedContext.userId, seedContext.otherUserId] },
    },
  });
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
          cpf: buildUniqueCpf("666"),
          name: "Manual Detail Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seedContext.otherClerkId,
          email: `manual-detail-other-${Date.now()}@example.com`,
          cpf: buildUniqueCpf("777"),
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

    await cleanupSplitArtifacts();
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
    await cleanupSplitArtifacts();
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
      description: "Receita atualizada",
      category: "Rendimentos",
    });
    expect(manualRecord?.amount.toNumber()).toBe(99.9);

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

  it("returns 400 when the patch category does not match the effective type", async () => {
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

    const response = await PATCH(
      new NextRequest("http://localhost", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "Salário e renda",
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

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Categoria inválida para despesa",
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("returns 409 when the manual transaction is already linked to a split", async () => {
    const transaction = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 23,
        dateTime: new Date("2025-12-07T10:00:00.000Z"),
        description: "Despesa dividida",
        category: "Compras",
      },
    });

    const unifiedProjection =
      await prisma.unifiedTransactions.findUniqueOrThrow({
        where: {
          userId_sourceType_transactionId: {
            userId: seedContext.userId,
            sourceType: "manual",
            transactionId: transaction.id,
          },
        },
      });

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo split manual",
        icon: "receipt",
        createdByUserId: seedContext.userId,
      },
    });

    const split = await prisma.transactionSplit.create({
      data: {
        groupId: group.id,
        unifiedTransactionId: unifiedProjection.id,
        createdByUserId: seedContext.userId,
      },
    });

    await prisma.transactionSplitParticipant.create({
      data: {
        transactionSplitId: split.id,
        userId: seedContext.otherUserId,
        shareBps: 10_000,
        shareAmountCents: 2300,
      },
    });

    const response = await PATCH(
      new NextRequest("http://localhost", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: "Despesa alterada indevidamente",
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

    expect(response.status).toBe(409);
    expect(payload).toEqual({
      success: false,
      error:
        "Não é possível editar uma transação manual já usada em divisões ou pagamentos",
    });

    const manualRecord = await prisma.manualTransaction.findUnique({
      where: { id: transaction.id },
      select: { description: true },
    });
    expect(manualRecord?.description).toBe("Despesa dividida");

    const unifiedProjectionAfter = await prisma.unifiedTransactions.findUnique({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
      select: { transactionName: true },
    });
    expect(unifiedProjectionAfter?.transactionName).toBe("Despesa dividida");
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("returns 409 when the manual transaction is already linked to a settlement on PATCH", async () => {
    const transaction = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 17,
        dateTime: new Date("2025-12-08T10:00:00.000Z"),
        description: "Despesa conciliada",
        category: "Compras",
      },
    });

    const unifiedProjection =
      await prisma.unifiedTransactions.findUniqueOrThrow({
        where: {
          userId_sourceType_transactionId: {
            userId: seedContext.userId,
            sourceType: "manual",
            transactionId: transaction.id,
          },
        },
      });

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo settlement manual patch",
        icon: "receipt",
        createdByUserId: seedContext.userId,
      },
    });

    await prisma.splitSettlement.create({
      data: {
        groupId: group.id,
        unifiedTransactionId: unifiedProjection.id,
        createdByUserId: seedContext.userId,
        payerUserId: seedContext.userId,
        recipientUserId: seedContext.otherUserId,
        amountCents: 1700,
      },
    });

    const response = await PATCH(
      new NextRequest("http://localhost", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: "Despesa alterada indevidamente",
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

    expect(response.status).toBe(409);
    expect(payload).toEqual({
      success: false,
      error:
        "Não é possível editar uma transação manual já usada em divisões ou pagamentos",
    });

    const manualRecord = await prisma.manualTransaction.findUnique({
      where: { id: transaction.id },
      select: { description: true },
    });
    expect(manualRecord?.description).toBe("Despesa conciliada");

    const unifiedProjectionAfter = await prisma.unifiedTransactions.findUnique({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
      select: { transactionName: true },
    });
    expect(unifiedProjectionAfter?.transactionName).toBe("Despesa conciliada");
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("tags invariant failures on PATCH when the unified projection is missing", async () => {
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

    await prisma.unifiedTransactions.delete({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
    });

    const response = await PATCH(
      new NextRequest("http://localhost", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: "Atualização sem projeção",
        }),
      }),
      {
        params: { id: transaction.id },
      }
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }

    expect(response.status).toBe(500);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: {
          action: "manual_transactions_update_invariant",
        },
      })
    );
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

  it("returns 409 when the manual transaction is already linked to a settlement", async () => {
    const transaction = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 17,
        dateTime: new Date("2025-12-08T10:00:00.000Z"),
        description: "Despesa conciliada",
        category: "Compras",
      },
    });

    const unifiedProjection =
      await prisma.unifiedTransactions.findUniqueOrThrow({
        where: {
          userId_sourceType_transactionId: {
            userId: seedContext.userId,
            sourceType: "manual",
            transactionId: transaction.id,
          },
        },
      });

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo smoke manual",
        icon: "receipt",
        createdByUserId: seedContext.userId,
      },
    });

    await prisma.splitSettlement.create({
      data: {
        groupId: group.id,
        unifiedTransactionId: unifiedProjection.id,
        createdByUserId: seedContext.userId,
        payerUserId: seedContext.userId,
        recipientUserId: seedContext.otherUserId,
        amountCents: 1700,
      },
    });

    const response = await DELETE(new NextRequest("http://localhost"), {
      params: { id: transaction.id },
    });
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload).toEqual({
      success: false,
      error:
        "Não é possível excluir uma transação manual já usada em divisões ou pagamentos",
    });

    const manualRecord = await prisma.manualTransaction.findUnique({
      where: { id: transaction.id },
      select: { deletedAt: true },
    });
    expect(manualRecord?.deletedAt).toBeNull();

    const unifiedProjectionAfter = await prisma.unifiedTransactions.findUnique({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
    });
    expect(unifiedProjectionAfter).not.toBeNull();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("tags invariant failures on DELETE when the unified projection is missing", async () => {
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

    await prisma.unifiedTransactions.delete({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: transaction.id,
        },
      },
    });

    const response = await DELETE(new NextRequest("http://localhost"), {
      params: { id: transaction.id },
    });
    if (!response) {
      throw new Error("Expected response to be defined");
    }

    expect(response.status).toBe(500);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: {
          action: "manual_transactions_delete_invariant",
        },
      })
    );
  });

  it("returns 401 when the user is not authenticated", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });

    const response = await GET(new NextRequest("http://localhost"), {
      params: { id: "manual-id" },
    });
    if (!response) {
      throw new Error("Expected response to be defined");
    }

    expect(response.status).toBe(401);
  });
});
