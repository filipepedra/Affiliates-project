/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireUser } from "@/lib/auth-helpers";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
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
      category: undefined,
      view: undefined,
      limit: undefined,
      days: undefined,
      eligibleOnly: false,
      includeInstallments: false,
      groupId: undefined,
      excludeRegisteredSettlements: false,
      excludeInternalGroupTransfers: false,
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

describe("GET /api/unified-transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
    expect(parseUnifiedTransactionsQuery).toHaveBeenCalled();
    expect(fetchUnifiedTransactions).not.toHaveBeenCalled();
  });
});
