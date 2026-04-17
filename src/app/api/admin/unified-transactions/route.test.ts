/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
} from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
  resolveTargetUser: jest.fn(),
}));

jest.mock("@/lib/unified-transactions", () => ({
  fetchUnifiedTransactions: jest.fn(),
  parseUnifiedTransactionsQuery: jest.fn(() => ({
    ok: true,
    params: {
      creditDebitType: "DEBITO",
      category: undefined,
      view: "transactions",
      limit: 100,
      days: undefined,
      eligibleOnly: true,
      includeInstallments: false,
      groupId: undefined,
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
    },
  })),
  UnifiedTransactionsError: class UnifiedTransactionsError extends Error {
    status: number;

    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    splitGroupMember: {
      findFirst: jest.fn(),
    },
  },
}));

describe("GET /api/admin/unified-transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (requireAdmin as jest.Mock).mockResolvedValue({ admin: { id: "admin-1" } });
    (resolveTargetUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1" },
    });
    (fetchUnifiedTransactions as jest.Mock).mockResolvedValue({
      success: true,
      view: "transactions",
      data: {
        transactions: [],
        totalTransactions: 0,
      },
    });
  });

  it("rejects groupId when the target user is not an active member", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: "DEBITO",
        category: undefined,
        view: "transactions",
        limit: 100,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
      },
    });
    (prisma.splitGroupMember.findFirst as jest.Mock).mockResolvedValue(null);

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1&groupId=group-1"
      )
    ))!;
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "groupId inválido",
    });
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });

  it("allows groupId when the target user is an active member", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: "DEBITO",
        category: undefined,
        view: "transactions",
        limit: 100,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
      },
    });
    (prisma.splitGroupMember.findFirst as jest.Mock).mockResolvedValue({
      id: "member-1",
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1&groupId=group-1"
      )
    ))!;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      data: {
        transactions: [],
        totalTransactions: 0,
      },
      view: "transactions",
    });
    expect(prisma.splitGroupMember.findFirst).toHaveBeenCalledWith({
      where: {
        groupId: "group-1",
        userId: "user-1",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    expect(fetchUnifiedTransactions).toHaveBeenCalledWith({
      userId: "user-1",
      creditDebitType: "DEBITO",
      category: undefined,
      view: "transactions",
      limit: 100,
      days: undefined,
      eligibleOnly: true,
      includeInstallments: false,
      groupId: "group-1",
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
    });
  });

  it("skips membership lookup when no groupId is provided", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: "DEBITO",
        category: undefined,
        view: "transactions",
        limit: 100,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: undefined,
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
      },
    });

    const response = (await GET(
      new NextRequest("http://localhost/api/admin/unified-transactions?userId=user-1")
    ))!;

    expect(response.status).toBe(200);
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).toHaveBeenCalled();
  });

  it("returns admin auth errors without querying memberships", async () => {
    (requireAdmin as jest.Mock).mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 401 }),
    });

    const response = (await GET(
      new NextRequest("http://localhost/api/admin/unified-transactions?userId=user-1")
    ))!;

    expect(response.status).toBe(401);
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });
});
