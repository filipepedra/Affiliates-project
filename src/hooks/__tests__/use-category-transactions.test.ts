jest.mock("query-string", () => ({
  parse: jest.fn(),
  stringify: jest.fn(),
}));

import { normalizeCategoryTransaction } from "@/hooks/use-category-transactions";

describe("normalizeCategoryTransaction", () => {
  it("garante que dateTime esteja sempre preenchido a partir de transactionDate", () => {
    const tx = normalizeCategoryTransaction({
      id: "1",
      transactionName: "Compra",
      amount: 123,
      dateTime: "2025-02-01T00:00:00.000Z",
      creditDebitType: "DEBITO",
    });

    expect(tx.dateTime).toBe("2025-02-01T00:00:00.000Z");
  });

  it("mantém dateTime se já veio preenchido", () => {
    const tx = normalizeCategoryTransaction({
      id: "2",
      name: "Compra",
      amount: 50,
      dateTime: "2025-02-02T12:00:00.000Z",
      creditDebitType: "CREDITO",
    });

    expect(tx.dateTime).toBe("2025-02-02T12:00:00.000Z");
  });

  it("preserva os campos opcionais de transação manual quando vêm tipados corretamente", () => {
    const tx = normalizeCategoryTransaction({
      id: "3",
      transactionName: "Receita manual",
      amount: 50,
      dateTime: "2025-02-03T12:00:00.000Z",
      creditDebitType: "CREDITO",
      sourceType: "manual",
      isManual: true,
      manualTransactionId: "manual-123",
    });

    expect(tx.sourceType).toBe("manual");
    expect(tx.isManual).toBe(true);
    expect(tx.manualTransactionId).toBe("manual-123");
  });

  it("normaliza campos opcionais inválidos para undefined", () => {
    const tx = normalizeCategoryTransaction({
      id: "4",
      transactionName: "Compra",
      amount: 10,
      dateTime: "2025-02-04T12:00:00.000Z",
      creditDebitType: "DEBITO",
      sourceType: 123,
      isManual: 1,
      manualTransactionId: false,
    });

    expect(tx.sourceType).toBeUndefined();
    expect(tx.isManual).toBeUndefined();
    expect(tx.manualTransactionId).toBeUndefined();
  });

  it("mantém os campos opcionais undefined quando eles não vêm no payload", () => {
    const tx = normalizeCategoryTransaction({
      id: "5",
      transactionName: "Compra",
      amount: 12,
      dateTime: "2025-02-05T12:00:00.000Z",
      creditDebitType: "DEBITO",
    });

    expect(tx.sourceType).toBeUndefined();
    expect(tx.isManual).toBeUndefined();
    expect(tx.manualTransactionId).toBeUndefined();
  });
});
