/** @jest-environment node */
import {
  accountIdentifier,
  getBrasilApiLookupDecision,
} from "./account-transaction-categorization";
import { callLLM } from "./llm-caller";
import { consultarCNPJ, validarCNPJ } from "@/lib/brasil-api";

jest.mock("./llm-caller", () => ({
  callLLM: jest.fn(),
}));

jest.mock("@/lib/brasil-api", () => ({
  consultarCNPJ: jest.fn(),
  validarCNPJ: jest.fn(),
}));

const mockCallLLM = callLLM as jest.Mock;
const mockConsultarCNPJ = consultarCNPJ as jest.Mock;
const mockValidarCNPJ = validarCNPJ as jest.Mock;

describe("getBrasilApiLookupDecision", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockValidarCNPJ.mockReturnValue(true);
  });

  it("returns generic path for PESSOA_NATURAL with 14 digits", () => {
    const decision = getBrasilApiLookupDecision(
      "PESSOA_NATURAL",
      "11222333000181"
    );

    expect(decision.shouldUseBrasilApi).toBe(false);
    expect(decision.decision).toBe("skip_natural_person");
  });

  it("returns unknown-person-type path when person type is null", () => {
    const decision = getBrasilApiLookupDecision(
      null,
      "11.222.333/0001-81"
    );

    expect(decision.shouldUseBrasilApi).toBe(false);
    expect(decision.decision).toBe("skip_unknown_person_type");
  });

  it("returns unknown-person-type path when person type is undefined", () => {
    const decision = getBrasilApiLookupDecision(
      undefined,
      "11.222.333/0001-81"
    );

    expect(decision.shouldUseBrasilApi).toBe(false);
    expect(decision.decision).toBe("skip_unknown_person_type");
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
    mockValidarCNPJ.mockReturnValue(false);

    const decision = getBrasilApiLookupDecision(
      "PESSOA_JURIDICA",
      "12345678901234"
    );

    expect(decision.shouldUseBrasilApi).toBe(false);
    expect(decision.decision).toBe("skip_invalid_cnpj");
  });
});

describe("accountIdentifier", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockValidarCNPJ.mockReturnValue(true);
  });

  it.each([
    ["DEBITO", "debit_generic"],
    ["CREDITO", "credit_generic"],
  ] as const)(
    "falls back to generic flow when Brasil API lookup fails (%s)",
    async (creditDebitType, expectedType) => {
      mockConsultarCNPJ.mockRejectedValueOnce(
        new Error("Brasil API unavailable")
      );
      mockCallLLM.mockResolvedValueOnce(
        JSON.stringify({
          knowledge_level: "inferred",
          reason_description: "transferencia identificada",
          reason_amount: "valor compatível",
          reason_time: "horário comercial",
          reason_credit_debit: "tipo consistente",
          amount_status: "positivo",
          amount_fit: "plausível",
          credit_debit_consistency: "consistente",
          summary: "transferência identificada",
          decision_kind: "transferencia",
          decision_basis: "descrição",
        })
      );

      const result = await accountIdentifier(
        "TRANSFERENCIA PIX",
        120,
        "2026-01-01T10:00:00Z",
        creditDebitType,
        "",
        "BRL",
        "11.222.333/0001-81",
        "PESSOA_JURIDICA"
      );

      expect(mockConsultarCNPJ).toHaveBeenCalledWith("11222333000181");
      expect(result.type).toBe(expectedType);
      expect(result.summary).toBe("transferência identificada");
    }
  );
});
