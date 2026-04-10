import {
  manualTransactionCreateSchema,
  manualTransactionPatchSchema,
  MANUAL_TRANSACTION_MAX_AMOUNT,
  ManualTransactionValidationError,
  normalizeManualTransactionCategory,
  parseManualTransactionListQuery,
} from "@/lib/validations/manual-transactions";

describe("manual transaction validations", () => {
  it("accepts a valid expense payload and normalizes aliased categories", () => {
    const result = manualTransactionCreateSchema.safeParse({
      type: "expense",
      amount: 123.45,
      dateTime: new Date("2025-12-10T12:00:00.000Z"),
      description: "  Almoço com cliente  ",
      category: "Alimentação",
    });

    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error("Expected payload to be valid");
    }

    expect(
      normalizeManualTransactionCategory(result.data.type, result.data.category)
    ).toBe("Restaurantes e bares");
  });

  it("rejects future dates", () => {
    const future = new Date(Date.now() + 60_000).toISOString();

    const result = manualTransactionCreateSchema.safeParse({
      type: "expense",
      amount: 50,
      dateTime: future,
      description: "Compra futura",
      category: "Compras",
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected payload to be invalid");
    }

    expect(result.error.issues[0]?.message).toBe(
      "Data da transação não pode estar no futuro"
    );
  });

  it("rejects amounts above the supported cents range", () => {
    const result = manualTransactionCreateSchema.safeParse({
      type: "expense",
      amount: MANUAL_TRANSACTION_MAX_AMOUNT + 0.01,
      dateTime: "2025-12-10T12:00:00.000Z",
      description: "Compra muito alta",
      category: "Compras",
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected payload to be invalid");
    }

    expect(result.error.issues[0]?.message).toBe(
      "Valor excede o limite permitido para transações manuais"
    );
  });

  it("rejects categories that do not match the transaction type", () => {
    const result = manualTransactionCreateSchema.safeParse({
      type: "income",
      amount: 100,
      dateTime: "2025-12-10T12:00:00.000Z",
      description: "Receita inválida",
      category: "Compras",
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected payload to be invalid");
    }

    expect(result.error.issues[0]?.message).toBe(
      "Categoria inválida para receita"
    );
  });

  it("rejects patch payloads when type and category conflict", () => {
    const result = manualTransactionPatchSchema.safeParse({
      type: "expense",
      category: "Salário e renda",
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected patch payload to be invalid");
    }

    expect(result.error.issues[0]?.message).toBe(
      "Categoria inválida para despesa"
    );
  });

  it("throws a typed validation error for normalized category mismatches", () => {
    expect(() =>
      normalizeManualTransactionCategory("income", "Compras")
    ).toThrow(ManualTransactionValidationError);
  });

  it("parses list filters and caps limit", () => {
    const result = parseManualTransactionListQuery(
      new URLSearchParams({
        type: "expense",
        from: "2025-12-01",
        to: "2025-12-31",
        limit: "999",
        cursor: "cursor-1",
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("Expected query to be valid");
    }

    expect(result.data.type).toBe("expense");
    expect(result.data.from).toEqual(new Date("2025-12-01T00:00:00.000Z"));
    expect(result.data.to).toEqual(new Date("2025-12-31T23:59:59.999Z"));
    expect(result.data.limit).toBe(100);
    expect(result.data.cursor).toBe("cursor-1");
  });

  it("keeps explicit timestamp upper bounds unchanged", () => {
    const result = parseManualTransactionListQuery(
      new URLSearchParams({
        to: "2025-12-31T12:34:56.789Z",
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("Expected query to be valid");
    }

    expect(result.data.to).toEqual(new Date("2025-12-31T12:34:56.789Z"));
  });

  it("rejects inverted date intervals", () => {
    const result = parseManualTransactionListQuery(
      new URLSearchParams({
        from: "2025-12-31",
        to: "2025-12-01",
      })
    );

    expect(result).toEqual({
      ok: false,
      error: "Intervalo de datas inválido",
    });
  });
});
