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
});
