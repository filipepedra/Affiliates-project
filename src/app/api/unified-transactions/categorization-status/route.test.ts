/** @jest-environment node */

import { NextResponse } from "next/server";
import { GET } from "./route";
import { requireUser } from "@/lib/auth-helpers";

jest.mock("@/lib/auth-helpers", () => {
  const actual = jest.requireActual("@/lib/auth-helpers");
  return {
    ...actual,
    requireUser: jest.fn(),
  };
});

jest.mock("@/lib/prisma", () => ({
  prisma: {
    unifiedTransactions: {
      count: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

describe("GET /api/unified-transactions/categorization-status", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 403 JSON envelope when auth helper rejects with 403", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 403 }),
    });

    const response = await GET(
      new Request(
        "http://localhost/api/unified-transactions/categorization-status"
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload).toEqual({ error: "Não autorizado" });
    expect(prisma.unifiedTransactions.count).not.toHaveBeenCalled();
  });
});
