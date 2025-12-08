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
      transactionDate: "2025-02-01T00:00:00.000Z",
      creditDebitType: "DEBITO",
    });

    expect(tx.dateTime).toBe("2025-02-01T00:00:00.000Z");
  });

  it("usa transactionDateTime caso transactionDate não esteja presente", () => {
    const tx = normalizeCategoryTransaction({
      id: "2",
      name: "Compra",
      amount: 50,
      transactionDateTime: "2025-02-02T12:00:00.000Z",
      creditDebitType: "CREDITO",
    });

    expect(tx.dateTime).toBe("2025-02-02T12:00:00.000Z");
  });
});
