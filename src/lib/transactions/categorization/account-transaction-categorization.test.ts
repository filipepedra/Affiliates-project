import { getBrasilApiLookupDecision } from "./account-transaction-categorization";

describe("getBrasilApiLookupDecision", () => {
  it("returns generic path for PESSOA_NATURAL with 14 digits", () => {
    const decision = getBrasilApiLookupDecision(
      "PESSOA_NATURAL",
      "11222333000181"
    );

    expect(decision.shouldUseBrasilApi).toBe(false);
    expect(decision.decision).toBe("skip_natural_person");
  });

  it("enables Brasil API lookup for PESSOA_JURIDICA with valid CNPJ", () => {
    const decision = getBrasilApiLookupDecision(
      "PESSOA_JURIDICA",
      "11.222.333/0001-81"
    );

    expect(decision.shouldUseBrasilApi).toBe(true);
    expect(decision.decision).toBe("pj_valid_cnpj_lookup");
  });

  it("returns generic path for PESSOA_JURIDICA with invalid 14 digits", () => {
    const decision = getBrasilApiLookupDecision(
      "PESSOA_JURIDICA",
      "12345678901234"
    );

    expect(decision.shouldUseBrasilApi).toBe(false);
    expect(decision.decision).toBe("skip_invalid_cnpj");
  });
});
