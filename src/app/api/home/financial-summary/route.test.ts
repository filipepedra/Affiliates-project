/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireUser } from "@/lib/auth-helpers";
import { getHomeFinancialSummary } from "@/lib/home-financial-summary";
import { captureServerException } from "@/lib/telemetry/server-exception";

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

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const { prisma } = jest.requireMock("@/lib/prisma");

function getHeaderValue(response: NextResponse, name: string) {
  const headers = response.headers as
    | Headers
    | Record<string, string>
    | undefined;

  if (headers && typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name);
  }

  if (headers && typeof headers === "object") {
    const headerRecord = headers as Record<string, string>;
    return headerRecord[name] ?? headerRecord[name.toLowerCase()] ?? null;
  }

  return null;
}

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
    expect(getHomeFinancialSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        monthStartDay: 5,
      })
    );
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
    expect(getHeaderValue(response, "Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private"
    );
  });

  it("returns 500 JSON envelope when summary aggregation fails", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1" },
    });
    (getHomeFinancialSummary as jest.Mock).mockRejectedValue(
      new Error("summary failed")
    );

    const response = await GET(
      new NextRequest("http://localhost/api/home/financial-summary")
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(getHeaderValue(response, "Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private"
    );
    expect(payload).toEqual({
      success: false,
      error: "Erro interno do servidor",
    });
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        userId: "user-1",
        route: "/api/home/financial-summary",
        feature: "home-financial-summary",
      })
    );
  });
});
