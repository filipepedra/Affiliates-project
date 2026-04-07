/** @jest-environment node */

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
  resolveTargetUser: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    unifiedTransactions: {
      findMany: jest.fn(),
    },
  },
}));

jest.mock("@/lib/transactions/date-utils", () => ({
  getCustomMonthPeriods: jest.fn(),
}));

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

describe("/api/admin/income-breakdown", () => {
  const mockRequireAdmin = requireAdmin as jest.Mock;
  const mockResolveTargetUser = resolveTargetUser as jest.Mock;
  const mockFindUnique = prisma.user.findUnique as jest.Mock;
  const mockFindMany = prisma.unifiedTransactions.findMany as jest.Mock;
  const mockGetCustomMonthPeriods = getCustomMonthPeriods as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCustomMonthPeriods.mockReturnValue([
      {
        start: new Date("2026-03-01T00:00:00.000Z"),
        end: new Date("2026-03-31T23:59:59.999Z"),
        label: "Março",
      },
    ]);
  });

  it("returns admin error responses", async () => {
    mockRequireAdmin.mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 401 }),
    });

    const response = await GET(
      new NextRequest("http://localhost/api/admin/income-breakdown?userId=u-1")
    );

    if (!response) {
      throw new Error("Expected response to be defined");
    }

    expect(response.status).toBe(401);
  });

  it("normalizes legacy categories in regularTransactions output", async () => {
    mockRequireAdmin.mockResolvedValue({ admin: { id: "admin-1" } });
    mockResolveTargetUser.mockResolvedValue({ user: { id: "user-1" } });
    mockFindUnique.mockResolvedValue({ monthStartDay: 1 });

    mockFindMany
      .mockResolvedValueOnce([
        {
          id: "tx-legacy",
          transactionName: "Transferência recebida",
          amount: 1200,
          category: "__UNCATEGORIZED__",
          transactionDateTime: new Date("2026-03-20T12:00:00.000Z"),
        },
      ])
      .mockResolvedValueOnce([]);

    const response = await GET(
      new NextRequest("http://localhost/api/admin/income-breakdown?userId=u-1")
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }

    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.regularTransactions).toHaveLength(1);
    expect(payload.data.regularTransactions[0].category).toBe("Outros");
  });
});
