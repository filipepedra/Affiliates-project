import {
  isSameHolder,
  normalizeCpfForComparison,
  normalizeDocument,
  getTransactionDate,
} from "./unified-transactions";

describe("normalizeDocument", () => {
  it("should remove non-digit characters", () => {
    expect(normalizeDocument("123.456.789-01")).toBe("12345678901");
    expect(normalizeDocument("12.345.678/0001-90")).toBe("12345678000190");
  });

  it("should return null for null or undefined", () => {
    expect(normalizeDocument(null)).toBeNull();
    expect(normalizeDocument(undefined)).toBeNull();
  });

  it("should return digits only", () => {
    expect(normalizeDocument("12345678901")).toBe("12345678901");
  });
});

describe("normalizeCpfForComparison", () => {
  it("should remove padding from 14-digit CPF (starts with 000)", () => {
    expect(normalizeCpfForComparison("00012345678901")).toBe("12345678901");
  });

  it("should preserve CPF that starts with zero (11 digits)", () => {
    expect(normalizeCpfForComparison("01234567890")).toBe("01234567890");
  });

  it("should preserve CPF without padding (11 digits)", () => {
    expect(normalizeCpfForComparison("12345678901")).toBe("12345678901");
  });

  it("should preserve CNPJ (14 digits, doesn't start with 000)", () => {
    expect(normalizeCpfForComparison("12345678000190")).toBe("12345678000190");
  });

  it("should return as-is for invalid lengths", () => {
    expect(normalizeCpfForComparison("12345")).toBe("12345");
    expect(normalizeCpfForComparison("123456789012345")).toBe("123456789012345");
  });

  it("should return document as-is for PESSOA_JURIDICA", () => {
    expect(normalizeCpfForComparison("00012345678901", "PESSOA_JURIDICA")).toBe(
      "00012345678901"
    );
  });
});

describe("isSameHolder", () => {
  describe("CPF comparison - success cases", () => {
    it("should return true when both CPFs are 11 digits and equal", () => {
      expect(
        isSameHolder("12345678901", "12345678901", null, null, null)
      ).toBe(true);
    });

    it("should return true when both CPFs are 14 digits with padding and equal", () => {
      expect(
        isSameHolder("00012345678901", "00012345678901", null, null, null)
      ).toBe(true);
    });

    it("should return true when userCpf is 11 digits and partieCpf is 14 digits (same CPF)", () => {
      expect(
        isSameHolder("12345678901", "00012345678901", null, null, null)
      ).toBe(true);
    });

    it("should return true when userCpf is 14 digits and partieCpf is 11 digits (same CPF)", () => {
      expect(
        isSameHolder("00012345678901", "12345678901", null, null, null)
      ).toBe(true);
    });

    it("should return true when CPF starts with zero and both are 11 digits", () => {
      expect(
        isSameHolder("01234567890", "01234567890", null, null, null)
      ).toBe(true);
    });

    it("should return true when CPF starts with zero: user 11 digits, partie 14 digits", () => {
      expect(
        isSameHolder("01234567890", "00001234567890", null, null, null)
      ).toBe(true);
    });

    it("should return true when CPF starts with zero: user 14 digits, partie 11 digits", () => {
      expect(
        isSameHolder("00001234567890", "01234567890", null, null, null)
      ).toBe(true);
    });

    it("should return true when partiePersonType is PESSOA_NATURAL and CPFs match", () => {
      expect(
        isSameHolder(
          "12345678901",
          "00012345678901",
          "PESSOA_NATURAL",
          null,
          null
        )
      ).toBe(true);
    });

    it("should handle CPFs with special characters", () => {
      expect(
        isSameHolder("123.456.789-01", "00012345678901", null, null, null)
      ).toBe(true);
    });
  });

  describe("CPF comparison - failure cases", () => {
    it("should return false when CPFs are different", () => {
      expect(
        isSameHolder("12345678901", "98765432100", null, null, null)
      ).toBe(false);
    });

    it("should return false when partiePersonType is PESSOA_JURIDICA", () => {
      expect(
        isSameHolder(
          "12345678901",
          "00012345678901",
          "PESSOA_JURIDICA",
          null,
          null
        )
      ).toBe(false);
    });

    it("should return false when partieCpf is a real CNPJ (14 digits, doesn't start with 000)", () => {
      expect(
        isSameHolder("12345678901", "12345678000190", null, null, null)
      ).toBe(false);
    });

    it("should return false when userCpf is null", () => {
      expect(isSameHolder(null, "12345678901", null, null, null)).toBe(false);
    });

    it("should return false when partieCpf is null", () => {
      expect(isSameHolder("12345678901", null, null, null, null)).toBe(false);
    });

    it("should return false when both CPFs are null", () => {
      expect(isSameHolder(null, null, null, null, null)).toBe(false);
    });
  });

  describe("Name comparison - success cases", () => {
    it("should return true when name matches in transactionName", () => {
      expect(
        isSameHolder(
          null,
          null,
          null,
          "João Silva Santos",
          "Transferência para João Silva Santos"
        )
      ).toBe(true);
    });

    it("should return true when name matches (case insensitive)", () => {
      expect(
        isSameHolder(
          null,
          null,
          null,
          "João Silva Santos",
          "TRANSFERÊNCIA PARA JOÃO SILVA SANTOS"
        )
      ).toBe(true);
    });

    it("should return true when name matches (with accents)", () => {
      expect(
        isSameHolder(
          null,
          null,
          null,
          "José da Silva",
          "Transferencia para Jose da Silva"
        )
      ).toBe(true);
    });
  });

  describe("Name comparison - failure cases", () => {
    it("should return false when only first name matches", () => {
      expect(
        isSameHolder(
          null,
          null,
          null,
          "João Silva",
          "Transferência para João"
        )
      ).toBe(false);
    });

    it("should return false when names don't match", () => {
      expect(
        isSameHolder(
          null,
          null,
          null,
          "João Silva",
          "Transferência para Maria Santos"
        )
      ).toBe(false);
    });

    it("should return false when userName is null", () => {
      expect(
        isSameHolder(null, null, null, null, "Transferência para João Silva")
      ).toBe(false);
    });

    it("should return false when transactionName is null", () => {
      expect(
        isSameHolder(null, null, null, "João Silva", null)
      ).toBe(false);
    });
  });

  describe("Priority: CPF over name", () => {
    it("should use CPF match even if name doesn't match", () => {
      expect(
        isSameHolder(
          "12345678901",
          "00012345678901",
          null,
          "João Silva",
          "Transferência para Maria Santos"
        )
      ).toBe(true);
    });

    it("should fallback to name when CPF doesn't match", () => {
      expect(
        isSameHolder(
          "12345678901",
          "98765432100",
          null,
          "João Silva",
          "Transferência para João Silva"
        )
      ).toBe(true);
    });
  });

  describe("getTransactionDate", () => {
    const transactionDateTime = new Date("2025-02-05T12:00:00Z");
    const billPostDate = new Date("2025-03-10T00:00:00Z");

    it("uses billPostDate for A_PRAZO installments when available", () => {
      const result = getTransactionDate(transactionDateTime, billPostDate, "A_PRAZO");
      expect(result).toEqual(billPostDate);
    });

    it("falls back to transactionDateTime when billPostDate is missing for A_PRAZO", () => {
      const result = getTransactionDate(transactionDateTime, null, "A_PRAZO");
      expect(result).toEqual(transactionDateTime);
    });

    it("uses transactionDateTime for non-installment transactions even if billPostDate exists", () => {
      const result = getTransactionDate(transactionDateTime, billPostDate, "A_VISTA");
      expect(result).toEqual(transactionDateTime);
    });
  });
});
