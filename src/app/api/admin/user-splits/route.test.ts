/** @jest-environment node */

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
  resolveTargetUser: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    transactionSplit: {
      findMany: jest.fn(),
    },
  },
}));

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { prisma } from "@/lib/prisma";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";

describe("/api/admin/user-splits", () => {
  const mockRequireAdmin = requireAdmin as jest.Mock;
  const mockResolveTargetUser = resolveTargetUser as jest.Mock;
  const mockFindMany = prisma.transactionSplit.findMany as jest.Mock;

  const baseSplit = {
    id: "split-1",
    groupId: "group-1",
    group: { id: "group-1", name: "Grupo", icon: "GP" },
    participants: [
      {
        userId: "user-target",
        shareBps: 5000,
        shareAmountCents: 500,
        user: {
          id: "user-target",
          name: "User Target",
          email: "user-target@example.com",
        },
      },
    ],
    unifiedTransaction: {
      id: "txn-1",
      userId: "user-target",
      transactionName: "Compra",
      amount: -10,
      brazilianAmount: null,
      currency: "BRL",
      transactionDateTime: new Date("2025-01-15T12:00:00.000Z"),
      transactionDate: new Date("2025-01-15T00:00:00.000Z"),
      creditDebitType: "DEBITO",
      category: "Mercado",
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns admin error responses", async () => {
    mockRequireAdmin.mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 401 }),
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/admin/user-splits?userId=user-target&months=6"
      )
    );

    if (!response) {
      throw new Error("Expected response to be defined");
    }

    expect(response.status).toBe(401);
  });

  it("uses the target user and builds byTransactionId", async () => {
    mockRequireAdmin.mockResolvedValue({
      admin: { id: "admin-1" },
    });
    mockResolveTargetUser.mockResolvedValue({
      user: { id: "user-target" },
    });

    const creditSplit = {
      ...baseSplit,
      id: "split-2",
      unifiedTransaction: {
        ...baseSplit.unifiedTransaction,
        id: "txn-2",
        creditDebitType: "CREDITO",
      },
    };

    const unsupportedTypeSplit = {
      ...baseSplit,
      id: "split-3",
      unifiedTransaction: {
        ...baseSplit.unifiedTransaction,
        id: "txn-3",
        creditDebitType: "PIX",
      },
    };

    const invalidAmountSplit = {
      ...baseSplit,
      id: "split-4",
      unifiedTransaction: {
        ...baseSplit.unifiedTransaction,
        id: "txn-4",
        amount: Number.NaN,
        brazilianAmount: undefined,
      },
    };

    mockFindMany.mockResolvedValue([
      baseSplit,
      creditSplit,
      unsupportedTypeSplit,
      invalidAmountSplit,
    ]);

    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const response = await GET(
      new NextRequest(
        "http://localhost/api/admin/user-splits?userId=user-target&months=6"
      )
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          participants: {
            some: { userId: "user-target" },
          },
        }),
      })
    );
    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.splits).toHaveLength(2);
    expect(payload.data.splits[0].unifiedTransactionId).toBe("txn-1");
    expect(payload.data.splits[1].unifiedTransactionId).toBe("txn-2");
    expect(payload.data.byTransactionId).toHaveProperty("txn-1");
    expect(payload.data.byTransactionId).toHaveProperty("txn-2");
    expect(payload.data.byTransactionId).not.toHaveProperty("txn-3");
    expect(payload.data.byTransactionId).not.toHaveProperty("txn-4");
    expect(warnSpy).toHaveBeenCalledTimes(2);

    warnSpy.mockRestore();
  });
});
