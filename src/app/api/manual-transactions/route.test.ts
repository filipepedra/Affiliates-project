/** @jest-environment node */

import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { GET, POST } from "./route";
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

describeIfDb("manual transactions collection route", () => {
  beforeAll(async () => {
    seedContext.clerkId = `clerk_manual_${Date.now()}`;
    seedContext.otherClerkId = `clerk_manual_other_${Date.now()}`;

    const [user, otherUser] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.clerkId,
          email: `manual-${Date.now()}@example.com`,
          cpf: buildUniqueCpf("444"),
          name: "Manual Owner",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seedContext.otherClerkId,
          email: `manual-other-${Date.now()}@example.com`,
          cpf: buildUniqueCpf("555"),
          name: "Manual Other",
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

  it("creates a manual transaction and projects it to unified transactions without async side effects", async () => {
    const syncJobCountBefore = await countSyncJobsForUser(seedContext.userId);

    const request = new NextRequest(
      "http://localhost/api/manual-transactions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "expense",
          amount: 57.9,
          dateTime: "2025-12-11T13:30:00.000Z",
          description: "  Almoço manual  ",
          category: "Alimentação",
        }),
      }
    );

    const response = await POST(request);
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(201);
    expect(payload.success).toBe(true);
    expect(payload.data).toMatchObject({
      type: "expense",
      amount: 57.9,
      currency: "BRL",
      description: "Almoço manual",
      category: "Restaurantes e bares",
    });

    const manualRecord = await prisma.manualTransaction.findUnique({
      where: { id: payload.data.id },
    });
    expect(manualRecord).not.toBeNull();
    expect(manualRecord?.creditDebitType).toBe("DEBITO");
    expect(manualRecord?.category).toBe("Restaurantes e bares");
    expect(manualRecord?.amount.toNumber()).toBe(57.9);

    const unifiedProjection = await prisma.unifiedTransactions.findUnique({
      where: {
        userId_sourceType_transactionId: {
          userId: seedContext.userId,
          sourceType: "manual",
          transactionId: payload.data.id,
        },
      },
    });

    expect(unifiedProjection).not.toBeNull();
    expect(unifiedProjection).toMatchObject({
      sourceType: "manual",
      transactionId: payload.data.id,
      transactionType: "MANUAL",
      transactionName: "Almoço manual",
      creditDebitType: "DEBITO",
      amount: 57.9,
      brazilianAmount: 57.9,
      isBillPayment: false,
      isInvestment: false,
      isInstallment: false,
      sameHolder: false,
      category: "Restaurantes e bares",
    });

    const syncJobCountAfter = await countSyncJobsForUser(seedContext.userId);
    expect(syncJobCountAfter).toBe(syncJobCountBefore);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("lists only the authenticated user manual transactions with filters and cursor pagination", async () => {
    const first = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 10,
        dateTime: new Date("2025-12-01T09:00:00.000Z"),
        description: "Primeira despesa",
        category: "Compras",
      },
    });
    const second = await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 20,
        dateTime: new Date("2025-12-02T09:00:00.000Z"),
        description: "Segunda despesa",
        category: "Compras",
      },
    });
    await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "income",
        amount: 30,
        dateTime: new Date("2025-12-03T09:00:00.000Z"),
        description: "Receita",
        category: "Salário e renda",
      },
    });
    await createManualTransaction({
      userId: seedContext.otherUserId,
      input: {
        type: "expense",
        amount: 99,
        dateTime: new Date("2025-12-04T09:00:00.000Z"),
        description: "Despesa de outro usuário",
        category: "Compras",
      },
    });

    const firstPageRequest = new NextRequest(
      "http://localhost/api/manual-transactions?type=expense&from=2025-12-01&to=2025-12-31&limit=1"
    );
    const firstPageResponse = await GET(firstPageRequest);
    if (!firstPageResponse) {
      throw new Error("Expected response to be defined");
    }
    const firstPagePayload = await firstPageResponse.json();

    expect(firstPageResponse.status).toBe(200);
    expect(firstPagePayload.success).toBe(true);
    expect(firstPagePayload.data.transactions).toHaveLength(1);
    expect(firstPagePayload.data.transactions[0].id).toBe(second.id);
    expect(firstPagePayload.data.nextCursor).toEqual(expect.any(String));

    const secondPageRequest = new NextRequest(
      `http://localhost/api/manual-transactions?type=expense&from=2025-12-01&to=2025-12-31&limit=1&cursor=${encodeURIComponent(
        firstPagePayload.data.nextCursor
      )}`
    );
    const secondPageResponse = await GET(secondPageRequest);
    if (!secondPageResponse) {
      throw new Error("Expected response to be defined");
    }
    const secondPagePayload = await secondPageResponse.json();

    expect(secondPageResponse.status).toBe(200);
    expect(secondPagePayload.data.transactions).toHaveLength(1);
    expect(secondPagePayload.data.transactions[0].id).toBe(first.id);
    expect(secondPagePayload.data.nextCursor).toBeNull();
  });

  it("treats a date-only to filter as inclusive of the whole day", async () => {
    await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 15,
        dateTime: new Date("2025-12-31T18:00:00.000Z"),
        description: "Despesa no fim do dia",
        category: "Compras",
      },
    });
    await createManualTransaction({
      userId: seedContext.userId,
      input: {
        type: "expense",
        amount: 25,
        dateTime: new Date("2026-01-01T09:00:00.000Z"),
        description: "Despesa do dia seguinte",
        category: "Compras",
      },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/manual-transactions?type=expense&to=2025-12-31"
      )
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.transactions).toHaveLength(1);
    expect(payload.data.transactions[0]).toMatchObject({
      description: "Despesa no fim do dia",
      amount: 15,
    });
    expect(payload.data.nextCursor).toBeNull();
  });

  it("returns 400 for an invalid cursor", async () => {
    const response = await GET(
      new NextRequest(
        "http://localhost/api/manual-transactions?cursor=not-a-valid-cursor"
      )
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Cursor inválido",
    });
  });

  it("returns 401 when the user is not authenticated", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });

    const response = await GET(
      new NextRequest("http://localhost/api/manual-transactions")
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }

    expect(response.status).toBe(401);
  });
});
