/** @jest-environment node */

jest.mock("@/lib/auth-helpers", () => ({
  requireUser: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    transactionSplit: {
      findMany: jest.fn(),
    },
  },
}));

import { GET } from "./route";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";

describe("/api/user-splits", () => {
  const mockRequireUser = requireUser as jest.Mock;
  const mockFindMany = prisma.transactionSplit.findMany as jest.Mock;

  const baseSplit = {
    id: "split-1",
    groupId: "group-1",
    group: { id: "group-1", name: "Grupo", icon: "GP" },
    participants: [
      {
        userId: "user-1",
        shareBps: 5000,
        shareAmountCents: 500,
        user: { id: "user-1", name: "User 1", email: "user1@example.com" },
      },
    ],
    unifiedTransaction: {
      id: "txn-1",
      userId: "user-1",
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

  it("returns only valid splits and builds byTransactionId", async () => {
    mockRequireUser.mockResolvedValue({
      user: { id: "user-1", email: "user1@example.com", name: "User 1" },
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
      new NextRequest("http://localhost/api/user-splits?months=6")
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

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
