import { serializeAccount } from "./account";

describe("serializeAccount", () => {
  it("keeps persisted brandName when it is already set", () => {
    const result = serializeAccount({
      id: "db-1",
      accountId: "acc-1",
      consentId: "consent-1",
      brandName: "Banco do Brasil",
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
    });

    expect(result.brandName).toBe("Banco do Brasil");
  });

  it("uses consent organizationName when brandName is null", () => {
    const result = serializeAccount({
      id: "db-1",
      accountId: "acc-1",
      consentId: "consent-1",
      brandName: null,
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
    });

    expect(result.brandName).toBe("Banco Teste");
  });

  it('uses "Banco" when both brandName and organizationName are null', () => {
    const result = serializeAccount({
      id: "db-1",
      accountId: "acc-1",
      consentId: "consent-1",
      brandName: null,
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
        organizationName: null,
        organizationLogo: null,
      },
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    });

    expect(result.brandName).toBe("Banco");
  });
});
