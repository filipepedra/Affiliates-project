import {
  buildCategoryKey,
  getPartieCnpjCpfKeyValue,
  normalizePartieCnpjCpf,
} from "./cache-key";

describe("cache key helpers", () => {
  describe("normalizePartieCnpjCpf", () => {
    it("returns null for null/undefined/empty", () => {
      expect(normalizePartieCnpjCpf()).toBeNull();
      expect(normalizePartieCnpjCpf(null)).toBeNull();
      expect(normalizePartieCnpjCpf("")).toBeNull();
      expect(normalizePartieCnpjCpf("   ")).toBeNull();
    });

    it("returns null for invalid zeros sequence", () => {
      expect(normalizePartieCnpjCpf("00000000000")).toBeNull();
      expect(normalizePartieCnpjCpf("00000000000000")).toBeNull();
    });

    it("trims and returns valid values", () => {
      expect(normalizePartieCnpjCpf(" 12345678901 ")).toBe("12345678901");
    });
  });

  describe("buildCategoryKey", () => {
    const base = {
      transactionName: "SHOP",
      sourceType: "account",
      creditDebitType: "DEBITO",
    };

    it("builds 3-part key when partieCnpjCpf is not valid", () => {
      expect(
        buildCategoryKey(
          base.transactionName,
          base.sourceType,
          base.creditDebitType,
          null
        )
      ).toBe("SHOP|account|DEBITO");

      expect(
        buildCategoryKey(
          base.transactionName,
          base.sourceType,
          base.creditDebitType,
          "00000000000"
        )
      ).toBe("SHOP|account|DEBITO");
    });

    it("builds 4-part key when partieCnpjCpf is valid", () => {
      expect(
        buildCategoryKey(
          base.transactionName,
          base.sourceType,
          base.creditDebitType,
          "12345678901"
        )
      ).toBe("SHOP|account|DEBITO|12345678901");
    });
  });

  describe("getPartieCnpjCpfKeyValue", () => {
    it("returns placeholder for invalid values", () => {
      expect(getPartieCnpjCpfKeyValue(null)).toBe("");
      expect(getPartieCnpjCpfKeyValue("00000000000")).toBe("");
      expect(getPartieCnpjCpfKeyValue("00000000000000")).toBe("");
      expect(getPartieCnpjCpfKeyValue("")).toBe("");
    });

    it("returns cleaned value for valid", () => {
      expect(getPartieCnpjCpfKeyValue(" 12345678901 ")).toBe("12345678901");
    });
  });
});
