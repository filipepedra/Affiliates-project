import { serializeCreditCard } from "./credit-card";

describe("serializeCreditCard", () => {
  it("uses consent organizationName when brandName is null", () => {
    const result = serializeCreditCard({
      id: "db-1",
      creditCardAccountId: "card-1",
      consentId: "consent-1",
      brandName: null,
      name: "Card",
      productType: "CREDITO",
      productAdditionalInfo: null,
      creditCardNetwork: "VISA",
      networkAdditionalInfo: null,
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      consent: {
        organizationName: "Banco Teste",
        organizationLogo: "logo",
      },
      paymentMethod: [],
      bills: [],
      limits: [],
    });

    expect(result.brandName).toBe("Banco Teste");
  });

  it('uses "Banco" when brandName and organizationName are null', () => {
    const result = serializeCreditCard({
      id: "db-1",
      creditCardAccountId: "card-1",
      consentId: "consent-1",
      brandName: null,
      name: "Card",
      productType: "CREDITO",
      productAdditionalInfo: null,
      creditCardNetwork: "VISA",
      networkAdditionalInfo: null,
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      consent: {
        organizationName: null,
        organizationLogo: null,
      },
      paymentMethod: [],
      bills: [],
      limits: [],
    });

    expect(result.brandName).toBe("Banco");
  });
});
