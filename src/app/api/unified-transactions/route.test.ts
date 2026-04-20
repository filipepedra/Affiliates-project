/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireUser } from "@/lib/auth-helpers";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  resolveAccessibleCreditCardAccountIds,
} from "@/lib/unified-transactions";

jest.mock("@/lib/auth-helpers", () => {
  const actual = jest.requireActual("@/lib/auth-helpers");
  return {
    ...actual,
    requireUser: jest.fn(),
  };
});

jest.mock("@/lib/unified-transactions", () => ({
  fetchUnifiedTransactions: jest.fn(),
  parseUnifiedTransactionsQuery: jest.fn(() => ({
    ok: true,
    params: {
      creditDebitType: undefined,
      sourceType: undefined,
      accountIds: [],
      category: undefined,
      view: undefined,
      limit: undefined,
      cursor: undefined,
      days: undefined,
      eligibleOnly: false,
      includeInstallments: false,
      groupId: undefined,
      excludeRegisteredSettlements: false,
      excludeInternalGroupTransfers: false,
      creditCardAccountId: undefined,
      creditCardAccountIds: undefined,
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

describe("GET /api/unified-transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (resolveAccessibleCreditCardAccountIds as jest.Mock).mockResolvedValue(
      undefined
    );
  });

  it("returns 403 JSON envelope when auth helper rejects with 403", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 403 }),
    });

    const response = await GET(
      new NextRequest("http://localhost/api/unified-transactions")
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload).toEqual({
      success: false,
      error: "Usuário não autenticado",
    });
    expect(parseUnifiedTransactionsQuery).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });

  it("returns 404 JSON envelope when auth helper rejects with 404", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Usuário não encontrado", { status: 404 }),
    });

    const response = await GET(
      new NextRequest("http://localhost/api/unified-transactions")
    );
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload).toEqual({
      success: false,
      error: "Usuário não encontrado no banco de dados",
    });
    expect(parseUnifiedTransactionsQuery).not.toHaveBeenCalled();
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });

  it("returns parse validation errors after authentication succeeds", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1", monthStartDay: 1 },
    });
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: false,
      error: {
        status: 400,
        message: "Cursor inválido",
      },
    });

    const response = await GET(
      new NextRequest("http://localhost/api/unified-transactions?cursor=bad")
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Cursor inválido",
    });
    expect(parseUnifiedTransactionsQuery).toHaveBeenCalledTimes(1);
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });

  it("passes account pagination filters through and returns paginated data", async () => {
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
        creditCardAccountId: undefined,
        creditCardAccountIds: undefined,
        statementMode: false,
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
      },
    });
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1", monthStartDay: 1 },
    });
    (fetchUnifiedTransactions as jest.Mock).mockResolvedValue({
      view: "transactions",
      data: {
        transactions: [{ id: "txn-1", category: "Food" }],
        totalTransactions: 1,
        pagination: {
          nextCursor: "cursor-2",
          hasMore: true,
          limit: 20,
        },
      },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/unified-transactions?view=transactions&sourceType=account&accountIds[]=account-1&accountIds[]=account-2&limit=20&cursor=cursor-1"
      )
    );
    const payload = await response.json();
    expect(response.status).toBe(200);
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
        transactions: [{ id: "txn-1", category: "Food" }],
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

  it("forwards statement filters to fetchUnifiedTransactions", async () => {
    (parseUnifiedTransactionsQuery as jest.Mock).mockReturnValue({
      ok: true,
      params: {
        creditDebitType: undefined,
        sourceType: undefined,
        accountIds: [],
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
        skipTotalCount: undefined,
        knownTotalTransactions: undefined,
      },
    });
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1", monthStartDay: 1 },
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
          nextCursor: "cursor-2",
          hasMore: true,
          limit: 20,
        },
      },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/unified-transactions?view=transactions&statementMode=1&creditCardAccountIds[]=card-1&creditCardAccountIds[]=card-2&limit=20&cursor=cursor-1"
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(fetchUnifiedTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        monthStartDay: 1,
        view: "transactions",
        limit: 20,
        cursor: "cursor-1",
        creditCardAccountId: "card-1",
        creditCardAccountIds: ["card-1", "card-2"],
        statementMode: true,
        verifiedCreditCardAccountIds: ["card-1", "card-2"],
      })
    );
    expect(payload.data.pagination).toEqual({
      hasMore: true,
      nextCursor: "cursor-2",
      limit: 20,
    });
  });
});
