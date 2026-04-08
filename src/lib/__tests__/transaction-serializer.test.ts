import { serializeTransaction } from "@/lib/serializers/transaction";

describe("serializeTransaction", () => {
  it("uses brazilianAmount when present and keeps original values", () => {
    const transaction = serializeTransaction({
      transactionId: "tx-1",
      completedAuthorisedPaymentType: "A_VISTA",
      creditDebitType: "DEBITO",
      transactionName: "Compra em USD",
      type: "Pagamento",
      transactionDateTime: new Date("2024-01-01T12:00:00Z"),
      amount: 10,
      currency: "USD",
      brazilianAmount: 50,
    });

    expect(transaction.amount).toBe(50);
    expect(transaction.brazilianAmount).toBe(50);
    expect(transaction.originalAmount).toBe(10);
    expect(transaction.originalCurrency).toBe("USD");
    expect(transaction.currency).toBe("BRL");
  });

  it("preserves manual transaction metadata when provided", () => {
    const transaction = serializeTransaction({
      transactionId: "manual-origin-1",
      completedAuthorisedPaymentType: "",
      creditDebitType: "DEBITO",
      transactionName: "Ajuste manual",
      type: "MANUAL",
      transactionDateTime: new Date("2025-12-01T09:00:00.000Z"),
      amount: 20,
      currency: "BRL",
      sourceType: "manual",
      isManual: true,
      manualTransactionId: "manual-origin-1",
    });

    expect(transaction.id).toBe("manual-origin-1");
    expect(transaction.sourceType).toBe("manual");
    expect(transaction.isManual).toBe(true);
    expect(transaction.manualTransactionId).toBe("manual-origin-1");
  });
});
