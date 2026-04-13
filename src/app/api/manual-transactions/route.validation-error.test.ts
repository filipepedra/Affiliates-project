/** @jest-environment node */

import { NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { POST } from "./route";
import { ManualTransactionValidationError } from "@/lib/validations/manual-transactions";
import { createManualTransaction } from "@/lib/manual-transactions";
import { requireUser } from "@/lib/auth-helpers";

jest.mock("@/lib/auth-helpers", () => ({
  requireUser: jest.fn(),
}));

jest.mock("@/lib/manual-transactions", () => ({
  createManualTransaction: jest.fn(),
  listManualTransactions: jest.fn(),
  ManualTransactionCursorError: class ManualTransactionCursorError extends Error {},
  ManualTransactionInvariantError: class ManualTransactionInvariantError extends Error {},
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

describe("manual transactions create route validation fallback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user-1" },
    });
  });

  it("returns 400 when the service throws a typed validation error", async () => {
    (createManualTransaction as jest.Mock).mockRejectedValue(
      new ManualTransactionValidationError("Categoria inválida para receita")
    );

    const response = await POST(
      new NextRequest("http://localhost/api/manual-transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "income",
          amount: 57.9,
          dateTime: "2025-12-11T13:30:00.000Z",
          description: "Receita manual",
          category: "Salário e renda",
        }),
      })
    );

    if (!response) {
      throw new Error("Expected validation response");
    }

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Categoria inválida para receita",
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
