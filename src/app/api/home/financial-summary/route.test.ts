/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireUser } from "@/lib/auth-helpers";
import { getHomeFinancialSummary } from "@/lib/home-financial-summary";

jest.mock("@/lib/auth-helpers", () => {
  const actual = jest.requireActual("@/lib/auth-helpers");
  return {
    ...actual,
    requireUser: jest.fn(),
  };
});

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
  },
}));

jest.mock("@/lib/home-financial-summary", () => ({
  getHomeFinancialSummary: jest.fn(),
}));

const { prisma } = jest.requireMock("@/lib/prisma");

describe("GET /api/home/financial-summary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ monthStartDay: 5 });
  });

  it("returns 403 JSON envelope when auth helper rejects with 403", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 403 }),
    });

    const response = await GET(
      new NextRequest("http://localhost/api/home/financial-summary")
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload).toEqual({
      success: false,
      error: "Usuário não autenticado",
    });
    expect(getHomeFinancialSummary).not.toHaveBeenCalled();
  });

  it("returns the home financial summary payload", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1" },
    });
    (getHomeFinancialSummary as jest.Mock).mockResolvedValue({
      totalBalance: 1500,
      income: { currentPeriodTotal: 2000 },
      expenses: { currentPeriodTotal: 750 },
      creditCards: {
        totalBill: 1200,
        totalLimit: 37176.43,
      },
      period: {
        start: "2026-04-05T03:00:00.000Z",
        end: "2026-05-05T02:59:59.999Z",
        label: "abril",
      },
    });

    const response = await GET(
      new NextRequest("http://localhost/api/home/financial-summary")
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(getHomeFinancialSummary).toHaveBeenCalledWith({
      userId: "user-1",
      monthStartDay: 5,
    });
    expect(payload).toEqual({
      totalBalance: 1500,
      income: { currentPeriodTotal: 2000 },
      expenses: { currentPeriodTotal: 750 },
      creditCards: {
        totalBill: 1200,
        totalLimit: 37176.43,
      },
      period: {
        start: "2026-04-05T03:00:00.000Z",
        end: "2026-05-05T02:59:59.999Z",
        label: "abril",
      },
    });
  });
});
