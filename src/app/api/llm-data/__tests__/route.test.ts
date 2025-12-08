import { NextResponse } from "next/server";

jest.mock("@/lib/utils", () => ({
  getLastCompleteMonthStart: () => new Date("2025-01-01T00:00:00.000Z"),
  getLastCompleteMonthEnd: () => new Date("2025-01-31T23:59:59.000Z"),
}));

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/prisma", () => {
  return {
    prisma: {
      user: {
        findUnique: jest.fn(),
      },
      unifiedTransactions: {
        findMany: jest.fn(),
      },
    },
  };
});

import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { GET } from "../route";

describe("/api/llm-data", () => {
  const mockAuth = auth as jest.Mock;
  const mockUserFind = (prisma.user.findUnique as jest.Mock);
  const mockUnifiedFind = (prisma.unifiedTransactions.findMany as jest.Mock);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("retorna transações unificadas com transactionDate e agrega totais", async () => {
    mockAuth.mockResolvedValue({ userId: "user-1" });
    mockUserFind.mockResolvedValue({ id: "user-1" });

    mockUnifiedFind.mockResolvedValue([
      {
        transactionId: "t-credit",
        transactionName: "Estorno",
        amount: 50,
        brazilianAmount: 50,
        currency: "BRL",
        transactionDate: new Date("2025-01-15T00:00:00.000Z"),
        transactionDateTime: new Date("2025-01-15T12:00:00.000Z"),
        creditDebitType: "CREDITO",
        transactionType: "ESTORNO",
        paymentType: null,
        payeeMcc: null,
        chargeNumber: null,
        chargeIdentificator: null,
        otherCreditsType: null,
        feeType: null,
        userId: "user-1",
        accountId: "acc-1",
        bankName: "Banco X",
        sourceType: "credit_card",
      },
      {
        transactionId: "t-debit",
        transactionName: "Mercado",
        amount: 100,
        brazilianAmount: 100,
        currency: "BRL",
        transactionDate: new Date("2025-01-10T00:00:00.000Z"),
        transactionDateTime: new Date("2025-01-10T09:00:00.000Z"),
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        paymentType: "A_VISTA",
        payeeMcc: 5411,
        chargeNumber: null,
        chargeIdentificator: null,
        otherCreditsType: null,
        feeType: null,
        userId: "user-1",
        accountId: "acc-1",
        bankName: "Banco X",
        sourceType: "credit_card",
      },
    ]);

    const response = await GET();
    expect(response instanceof NextResponse).toBe(true);

    const data = await response.json();

    expect(data.creditCardTransactions).toHaveLength(2);
    expect(data.creditCardTransactions[0]).toHaveProperty(
      "transactionDate"
    );
    expect(data.creditCardTransactions[0].transactionDate).toBe(
      "2025-01-15T00:00:00.000Z"
    );

    expect(data.totalSpent).toBe(100);
    expect(data.totalCredits).toBe(50);

    expect(data.topMCCs).toEqual([
      { mcc: "5411", total: 100, count: 1 },
    ]);
  });

  it("consulta o banco ordenando por transactionDate desc, com tie-break em transactionDateTime", async () => {
    mockAuth.mockResolvedValue({ userId: "user-1" });
    mockUserFind.mockResolvedValue({ id: "user-1" });

    mockUnifiedFind.mockResolvedValue([]);

    await GET();

    expect(mockUnifiedFind).toHaveBeenCalledTimes(1);
    const args = mockUnifiedFind.mock.calls[0][0];
    expect(args.orderBy).toEqual([
      { transactionDate: "desc" },
      { transactionDateTime: "desc" },
    ]);
  });
});
