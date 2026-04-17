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
      creditCardAccountId: undefined,
      statementMode: false,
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
        creditCardAccountId: undefined,
        statementMode: false,
      },
    });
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

  it("returns admin auth error responses unchanged", async () => {
    (requireAdmin as jest.Mock).mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 401 }),
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1"
      )
    ))!;

    expect(response.status).toBe(401);
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });

  it("rejects groupId when the split-eligible target user is not an active member", async () => {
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
        creditCardAccountId: undefined,
        statementMode: false,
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

  it("allows groupId when the split-eligible target user is an active member", async () => {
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
        creditCardAccountId: undefined,
        statementMode: false,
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
      creditCardAccountId: undefined,
      statementMode: false,
    });
  });

  it("skips membership lookup when no groupId is provided", async () => {
    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1"
      )
    ))!;

    expect(response.status).toBe(200);
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).toHaveBeenCalled();
  });

  it("passes account pagination filters through for admin requests", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: undefined,
        sourceType: "account",
        accountIds: ["account-1", "account-2"],
        category: undefined,
        view: "transactions",
        limit: 20,
        cursor: "cursor-1",
        days: undefined,
        eligibleOnly: false,
        includeInstallments: false,
        groupId: undefined,
        excludeRegisteredSettlements: false,
        excludeInternalGroupTransfers: false,
      },
    });
    (fetchUnifiedTransactions as jest.Mock).mockResolvedValue({
      success: true,
      view: "transactions",
      data: {
        transactions: [{ id: "txn-1" }],
        totalTransactions: 1,
        pagination: {
          nextCursor: "cursor-2",
          hasMore: true,
          limit: 20,
        },
      },
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1&view=transactions&sourceType=account&accountIds[]=account-1&accountIds[]=account-2&limit=20&cursor=cursor-1"
      )
    ))!;
    const payload = await response.json();

    expect(fetchUnifiedTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        view: "transactions",
        sourceType: "account",
        accountIds: ["account-1", "account-2"],
        limit: 20,
        cursor: "cursor-1",
      })
    );
    expect(payload).toEqual({
      success: true,
      data: {
        transactions: [{ id: "txn-1" }],
        totalTransactions: 1,
        pagination: {
          nextCursor: "cursor-2",
          hasMore: true,
          limit: 20,
        },
      },
      view: "transactions",
    });
  });

  it("ignores stale groupId for non-eligible transaction requests", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: "DEBITO",
        category: undefined,
        view: "transactions",
        limit: 100,
        days: undefined,
        eligibleOnly: false,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
        creditCardAccountId: undefined,
        statementMode: false,
      },
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1&groupId=group-1&view=transactions"
      )
    ))!;

    expect(response.status).toBe(200);
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).toHaveBeenCalledWith({
      userId: "user-1",
      creditDebitType: "DEBITO",
      category: undefined,
      view: "transactions",
      limit: 100,
      days: undefined,
      eligibleOnly: false,
      includeInstallments: false,
      groupId: "group-1",
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
      creditCardAccountId: undefined,
      statementMode: false,
    });
  });

  it("ignores stale groupId for summary requests", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: "DEBITO",
        category: undefined,
        view: "summary",
        limit: 100,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
        creditCardAccountId: undefined,
        statementMode: false,
      },
    });
    (fetchUnifiedTransactions as jest.Mock).mockResolvedValueOnce({
      success: true,
      view: "summary",
      data: {
        monthlyTotals: [],
        categoriesByMonth: [],
        overallCategories: [],
        totalTransactions: 0,
      },
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1&groupId=group-1&view=summary&type=DEBITO"
      )
    ))!;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      data: {
        monthlyTotals: [],
        categoriesByMonth: [],
        overallCategories: [],
        totalTransactions: 0,
      },
      view: "summary",
    });
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).toHaveBeenCalledWith({
      userId: "user-1",
      creditDebitType: "DEBITO",
      category: undefined,
      view: "summary",
      limit: 100,
      days: undefined,
      eligibleOnly: true,
      includeInstallments: false,
      groupId: "group-1",
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
      creditCardAccountId: undefined,
      statementMode: false,
    });
  });

  it("forwards statement filters to fetchUnifiedTransactions for the resolved user", async () => {
    (resolveTargetUser as jest.Mock).mockResolvedValue({
      user: { id: "user-42" },
    });
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: undefined,
        category: undefined,
        view: "transactions",
        limit: 500,
        days: undefined,
        eligibleOnly: false,
        includeInstallments: false,
        groupId: undefined,
        excludeRegisteredSettlements: false,
        excludeInternalGroupTransfers: false,
        creditCardAccountId: "card-1",
        statementMode: true,
      },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-42&view=transactions&statementMode=1&creditCardAccountId=card-1"
      )
    );

    expect(response?.status).toBe(200);
    expect(parseUnifiedTransactionsQuery).toHaveBeenCalled();
    expect(prisma.splitGroupMember.findFirst).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-42",
        view: "transactions",
        creditCardAccountId: "card-1",
        statementMode: true,
      })
    );
  });
});
