import { serializeAccount } from "./account";
import { ITAU_COMPE_CODE } from "../bank-helper";

const baseAccount = {
  id: "db-1",
  accountId: "acc-1",
  consentId: "consent-1",
  brandName: "Banco Teste",
  type: "CONTA",
  compeCode: "001",
  availableAmount: 100,
  blockedAmount: 0,
  automaticallyInvestedAmount: 0,
  availableAmountCurrency: "BRL",
  balanceUpdateDateTime: null,
  branchCode: "0001",
  number: "123",
  checkDigit: "0",
  consent: {
    organizationName: "Banco Teste",
    organizationLogo: "logo",
  },
  lastTransactionUpdate: null,
  lastTransactionSync: null,
};

describe("serializeAccount", () => {
  it("keeps persisted brandName when it is already set", () => {
    const result = serializeAccount({
      ...baseAccount,
      brandName: "Banco do Brasil",
    });

    expect(result.brandName).toBe("Banco do Brasil");
  });

  it("uses consent organizationName when brandName is null", () => {
    const result = serializeAccount({
      ...baseAccount,
      brandName: null,
    });

    expect(result.brandName).toBe("Banco Teste");
  });

  it('uses "Banco" when both brandName and organizationName are null', () => {
    const result = serializeAccount({
      ...baseAccount,
      brandName: null,
      consent: { organizationName: null, organizationLogo: null },
    });

    expect(result.brandName).toBe("Banco");
  });

  describe("balance.total", () => {
    it("sums availableAmount and automaticallyInvestedAmount for Itaú (compeCode 341)", () => {
      const result = serializeAccount({
        ...baseAccount,
        compeCode: ITAU_COMPE_CODE,
        availableAmount: 1.0,
        automaticallyInvestedAmount: 3082.05,
      });

      expect(result.balance.total).toBeCloseTo(3083.05, 2);
    });

    it("uses only availableAmount for Itaú when automaticallyInvestedAmount equals availableAmount (Personalité inclusive reporting)", () => {
      const result = serializeAccount({
        ...baseAccount,
        compeCode: ITAU_COMPE_CODE,
        availableAmount: 1.06,
        automaticallyInvestedAmount: 1.06,
      });

      expect(result.balance.total).toBeCloseTo(1.06, 2);
    });

    it("sums for Itaú when availableAmount is zero and automaticallyInvestedAmount is non-zero (all-in fund)", () => {
      const result = serializeAccount({
        ...baseAccount,
        compeCode: ITAU_COMPE_CODE,
        availableAmount: 0,
        automaticallyInvestedAmount: 500,
      });

      expect(result.balance.total).toBeCloseTo(500, 2);
    });

    it("uses only availableAmount for non-Itaú banks even when automaticallyInvestedAmount > 0", () => {
      // Nubank reports automaticallyInvestedAmount == availableAmount (overlap, not exclusive)
      const result = serializeAccount({
        ...baseAccount,
        compeCode: "260", // Nubank
        availableAmount: 2.03,
        automaticallyInvestedAmount: 2.03,
      });

      expect(result.balance.total).toBeCloseTo(2.03, 2);
    });

    it("uses availableAmount when automaticallyInvestedAmount is zero (any bank)", () => {
      const result = serializeAccount({
        ...baseAccount,
        availableAmount: 500,
        automaticallyInvestedAmount: 0,
      });

      expect(result.balance.total).toBeCloseTo(500, 2);
    });

    it("uses availableAmount when automaticallyInvestedAmount is zero for Itaú", () => {
      const result = serializeAccount({
        ...baseAccount,
        compeCode: ITAU_COMPE_CODE,
        availableAmount: 1000,
        automaticallyInvestedAmount: 0,
      });

      expect(result.balance.total).toBeCloseTo(1000, 2);
    });

    it("does not include blockedAmount in total", () => {
      const result = serializeAccount({
        ...baseAccount,
        availableAmount: 500,
        blockedAmount: 200,
        automaticallyInvestedAmount: 0,
      });

      expect(result.balance.total).toBeCloseTo(500, 2);
    });
  });
});
