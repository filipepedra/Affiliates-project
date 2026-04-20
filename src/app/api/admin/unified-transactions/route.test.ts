/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  resolveAccessibleCreditCardAccountIds,
} from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
  resolveTargetUser: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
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
      cursor: undefined,
      days: undefined,
      eligibleOnly: true,
      includeInstallments: false,
      groupId: undefined,
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
      creditCardAccountId: undefined,
      statementMode: false,
      skipTotalCount: undefined,
      knownTotalTransactions: undefined,
    },
  })),
  resolveAccessibleCreditCardAccountIds: jest.fn(),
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
    (resolveAccessibleCreditCardAccountIds as jest.Mock).mockResolvedValue(
      undefined
    );
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: "DEBITO",
        category: undefined,
        view: "transactions",
        limit: 100,
        cursor: undefined,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: undefined,
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
        creditCardAccountId: undefined,
        statementMode: false,
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
      },
    });
    (requireAdmin as jest.Mock).mockResolvedValue({ admin: { id: "admin-1" } });
    (resolveTargetUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1", monthStartDay: 1 },
    });
    (fetchUnifiedTransactions as jest.Mock).mockResolvedValue({
      success: true,
      view: "transactions",
      data: {
        transactions: [],
        totalTransactions: 0,
        pagination: {
          hasMore: false,
          nextCursor: null,
        },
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

  it("returns target-user resolution errors unchanged", async () => {
    (resolveTargetUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Usuário não encontrado", { status: 404 }),
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=missing-user"
      )
    ))!;

    expect(response.status).toBe(404);
    expect(parseUnifiedTransactionsQuery).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });

  it("returns query validation errors before fetching admin data", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: false,
      error: {
        status: 400,
        message: "Cursor inválido",
      },
    });

    const response = (await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-1&cursor=bad"
      )
    ))!;
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Cursor inválido",
    });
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
        cursor: undefined,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
        creditCardAccountId: undefined,
        statementMode: false,
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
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
        cursor: undefined,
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
        pagination: {
          hasMore: false,
          nextCursor: null,
        },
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
      monthStartDay: 1,
      verifiedCreditCardAccountIds: undefined,
      creditDebitType: "DEBITO",
      category: undefined,
      view: "transactions",
      limit: 100,
      cursor: undefined,
      days: undefined,
      eligibleOnly: true,
      includeInstallments: false,
      groupId: "group-1",
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
      creditCardAccountId: undefined,
      statementMode: false,
      skipTotalCount: undefined,
      knownTotalTransactions: undefined,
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
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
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
        monthStartDay: 1,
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
        cursor: undefined,
        days: undefined,
        eligibleOnly: false,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
        creditCardAccountId: undefined,
        statementMode: false,
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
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
      monthStartDay: 1,
      verifiedCreditCardAccountIds: undefined,
      creditDebitType: "DEBITO",
      category: undefined,
      view: "transactions",
      limit: 100,
      cursor: undefined,
      days: undefined,
      eligibleOnly: false,
      includeInstallments: false,
      groupId: "group-1",
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
      creditCardAccountId: undefined,
      statementMode: false,
      skipTotalCount: undefined,
      knownTotalTransactions: undefined,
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
        cursor: undefined,
        days: undefined,
        eligibleOnly: true,
        includeInstallments: false,
        groupId: "group-1",
        excludeRegisteredSettlements: true,
        excludeInternalGroupTransfers: true,
        creditCardAccountId: undefined,
        statementMode: false,
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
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
      monthStartDay: 1,
      verifiedCreditCardAccountIds: undefined,
      creditDebitType: "DEBITO",
      category: undefined,
      view: "summary",
      limit: 100,
      cursor: undefined,
      days: undefined,
      eligibleOnly: true,
      includeInstallments: false,
      groupId: "group-1",
      excludeRegisteredSettlements: true,
      excludeInternalGroupTransfers: true,
      creditCardAccountId: undefined,
      statementMode: false,
      skipTotalCount: undefined,
      knownTotalTransactions: undefined,
    });
  });

  it("forwards statement filters and cursor to fetchUnifiedTransactions for the resolved user", async () => {
    (resolveTargetUser as jest.Mock).mockResolvedValue({
      user: { id: "user-42", monthStartDay: 1 },
    });
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: undefined,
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
        creditCardAccountId: "card-1",
        creditCardAccountIds: ["card-1", "card-2"],
        statementMode: true,
        skipTotalCount: true,
        knownTotalTransactions: 12,
      },
    });
    (resolveAccessibleCreditCardAccountIds as jest.Mock).mockResolvedValue([
      "card-1",
      "card-2",
    ]);
    (fetchUnifiedTransactions as jest.Mock).mockResolvedValue({
      view: "transactions",
      data: {
        transactions: [],
        totalTransactions: 12,
        pagination: {
          hasMore: true,
          nextCursor: "cursor-2",
        },
      },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-42&view=transactions&statementMode=1&creditCardAccountIds[]=card-1&creditCardAccountIds[]=card-2&limit=20&cursor=cursor-1"
      )
    );

    if (!response) {
      throw new Error("Expected a response");
    }

    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(parseUnifiedTransactionsQuery).toHaveBeenCalled();
    expect(fetchUnifiedTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-42",
        monthStartDay: 1,
        view: "transactions",
        limit: 20,
        cursor: "cursor-1",
        creditCardAccountId: "card-1",
        creditCardAccountIds: ["card-1", "card-2"],
        statementMode: true,
        skipTotalCount: true,
        knownTotalTransactions: 12,
        verifiedCreditCardAccountIds: ["card-1", "card-2"],
      })
    );
    expect(payload.data.pagination).toEqual({
      hasMore: true,
      nextCursor: "cursor-2",
    });
  });

  it("reports unexpected failures through captureServerException", async () => {
    (resolveTargetUser as jest.Mock).mockResolvedValue({
      user: { id: "user-42", monthStartDay: 1 },
    });
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: undefined,
        category: undefined,
        view: "transactions",
        limit: 20,
        cursor: undefined,
        days: undefined,
        eligibleOnly: false,
        includeInstallments: false,
        groupId: undefined,
        excludeRegisteredSettlements: false,
        excludeInternalGroupTransfers: false,
        creditCardAccountId: "card-1",
        statementMode: true,
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
      },
    });
    (resolveAccessibleCreditCardAccountIds as jest.Mock).mockResolvedValue([
      "card-1",
    ]);
    (fetchUnifiedTransactions as jest.Mock).mockRejectedValue(
      new Error("unexpected")
    );

    const response = await GET(
      new NextRequest(
        "http://localhost/api/admin/unified-transactions?userId=user-42&view=transactions&statementMode=1&creditCardAccountId=card-1"
      )
    );

    if (!response) {
      throw new Error("Expected a response");
    }

    expect(response.status).toBe(500);
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        userId: "user-42",
        route: "/api/admin/unified-transactions",
        sentry: expect.objectContaining({
          extra: expect.objectContaining({
            hasCreditCardAccountId: true,
            hasCursor: false,
            isAdminRoute: true,
            limit: 20,
            statementMode: true,
          }),
        }),
      })
    );
  });
});
