/** @jest-environment node */

import { NextResponse } from "next/server";
import { POST } from "./route";
import { requireUser } from "@/lib/auth-helpers";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { inngest } from "@/inngest/client";

jest.mock("@/lib/auth-helpers", () => {
  const actual = jest.requireActual("@/lib/auth-helpers");
  return {
    ...actual,
    requireUser: jest.fn(),
  };
});

jest.mock("@/lib/sync-new-unified-transactions", () => ({
  syncNewUnifiedTransactionsWithoutCategories: jest.fn(),
}));

jest.mock("@/inngest/client", () => ({
  inngest: {
    send: jest.fn(),
  },
}));

describe("POST /api/unified-transactions/sync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 403 JSON envelope when auth helper rejects with 403", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Não autorizado", { status: 403 }),
    });

    const response = await POST(
      new Request("http://localhost/api/unified-transactions/sync", {
        method: "POST",
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload).toEqual({
      success: false,
      error: "Usuário não autenticado",
    });
    expect(syncNewUnifiedTransactionsWithoutCategories).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });
});
