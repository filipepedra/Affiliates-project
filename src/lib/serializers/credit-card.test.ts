import { serializeCreditCard } from "./credit-card";
import {
  getCreditCardSummary,
  normalizeCreditCardLimit,
} from "./credit-card-summary";

const buildCreditCardInput = () => ({
  id: "db-1",
  creditCardAccountId: "card-1",
  consentId: "consent-1",
  brandName: "Banco Teste",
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
  paymentMethod: [] as Array<{
    id: string;
    identificationNumber: string;
    isMultipleCreditCard: boolean;
  }>,
  bills: [] as Array<{
    id: string;
    billId: string;
    dueDate: Date;
    billTotalAmount: number;
    billTotalAmountCurrency: string;
    billMinimumAmount: number;
    billMinimumAmountCurrency: string;
    isInstalment: boolean;
  }>,
  limits: [] as Array<{
    id: string;
    creditLineLimitType: string;
    consolidationType: string;
    identificationNumber: string;
    lineName: string;
    lineNameAdditionalInfo: string | null;
    isLimitFlexible: boolean;
    limitAmount: number;
    limitAmountCurrency: string;
    limitAmountReason: string | null;
    usedAmount: number;
    usedAmountCurrency: string;
    availableAmount: number;
    availableAmountCurrency: string;
    customizedLimitAmount: number | null;
    customizedLimitAmountCurrency: string | null;
  }>,
});

describe("serializeCreditCard", () => {
  it("keeps persisted brandName when it is already set", () => {
    const result = serializeCreditCard({
      id: "db-1",
      creditCardAccountId: "card-1",
      consentId: "consent-1",
      brandName: "Banco do Brasil",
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

    expect(result.brandName).toBe("Banco do Brasil");
  });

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
      ...buildCreditCardInput(),
      brandName: null,
      consent: {
        organizationName: null,
        organizationLogo: null,
      },
    });

    expect(result.brandName).toBe("Banco");
  });

  it("selects the bill with the greatest dueDate", () => {
    const recentBill = {
      dueDate: new Date("2026-04-20T00:00:00.000Z"),
      billTotalAmount: 450,
      billTotalAmountCurrency: "BRL",
    };
    const recentBillInput = {
      id: "bill-2",
      billId: "bill-2",
      dueDate: recentBill.dueDate,
      billTotalAmount: recentBill.billTotalAmount,
      billTotalAmountCurrency: recentBill.billTotalAmountCurrency,
      billMinimumAmount: 100,
      billMinimumAmountCurrency: "BRL",
      isInstalment: false,
    };

    const result = serializeCreditCard({
      ...buildCreditCardInput(),
      bills: [
        {
          id: "bill-1",
          billId: "bill-1",
          dueDate: new Date("2026-03-20T00:00:00.000Z"),
          billTotalAmount: 300,
          billTotalAmountCurrency: "BRL",
          billMinimumAmount: 50,
          billMinimumAmountCurrency: "BRL",
          isInstalment: false,
        },
        recentBillInput,
      ],
    });

    expect(result.selectedBill).toEqual(recentBill);
  });

  it("normalizes limits by active payment methods and logical deduplication", () => {
    const normalizedLimit = {
      creditLineLimitType: "CREDITO_A_VISTA",
      consolidationType: "CONSOLIDADO",
      limitAmount: 37176.43,
      limitAmountCurrency: "BRL",
    };
    const normalizedLimitInput = {
      id: "limit-1",
      identificationNumber: "active-1",
      lineName: "Limite total",
      lineNameAdditionalInfo: null,
      isLimitFlexible: false,
      limitAmountReason: null,
      usedAmount: 1000,
      usedAmountCurrency: "BRL",
      availableAmount: 36176.43,
      availableAmountCurrency: "BRL",
      customizedLimitAmount: null,
      customizedLimitAmountCurrency: null,
      ...normalizedLimit,
    };

    const result = serializeCreditCard({
      ...buildCreditCardInput(),
      paymentMethod: [
        {
          id: "pm-1",
          identificationNumber: "active-1",
          isMultipleCreditCard: false,
        },
        {
          id: "pm-2",
          identificationNumber: "active-2",
          isMultipleCreditCard: false,
        },
      ],
      limits: [
        normalizedLimitInput,
        {
          ...normalizedLimitInput,
          id: "limit-2",
          identificationNumber: "active-2",
        },
        {
          ...normalizedLimitInput,
          id: "limit-3",
          identificationNumber: "inactive-1",
          limitAmount: 999999,
          availableAmount: 999999,
        },
      ],
    });

    expect(result.normalizedLimit).toEqual(normalizedLimit);
  });

  it("keeps distinct logical limit groups when amount-bearing fields differ", () => {
    const creditCard = {
      ...buildCreditCardInput(),
      paymentMethod: [
        {
          id: "pm-1",
          identificationNumber: "active-1",
          isMultipleCreditCard: false,
        },
        {
          id: "pm-2",
          identificationNumber: "active-2",
          isMultipleCreditCard: false,
        },
      ],
      limits: [
        {
          id: "limit-1",
          creditLineLimitType: "CREDITO_A_VISTA",
          consolidationType: "CONSOLIDADO",
          identificationNumber: "active-1",
          lineName: "Limite total",
          lineNameAdditionalInfo: null,
          isLimitFlexible: false,
          limitAmount: 1200,
          limitAmountCurrency: "BRL",
          limitAmountReason: null,
          usedAmount: 100,
          usedAmountCurrency: "BRL",
          availableAmount: 1100,
          availableAmountCurrency: "BRL",
          customizedLimitAmount: null,
          customizedLimitAmountCurrency: null,
        },
        {
          id: "limit-2",
          creditLineLimitType: "CREDITO_A_VISTA",
          consolidationType: "CONSOLIDADO",
          identificationNumber: "active-2",
          lineName: "Limite total",
          lineNameAdditionalInfo: null,
          isLimitFlexible: false,
          limitAmount: 900,
          limitAmountCurrency: "BRL",
          limitAmountReason: null,
          usedAmount: 50,
          usedAmountCurrency: "BRL",
          availableAmount: 850,
          availableAmountCurrency: "BRL",
          customizedLimitAmount: null,
          customizedLimitAmountCurrency: null,
        },
      ],
    };

    expect(getCreditCardSummary(creditCard).logicalLimitGroupCount).toBe(2);
    expect(serializeCreditCard(creditCard).normalizedLimit).toEqual({
      creditLineLimitType: "CREDITO_A_VISTA",
      consolidationType: "CONSOLIDADO",
      limitAmount: 1200,
      limitAmountCurrency: "BRL",
    });
  });

  it("keeps the first logical group when more than one limit group remains", () => {
    const creditCard = {
      ...buildCreditCardInput(),
      paymentMethod: [
        {
          id: "pm-1",
          identificationNumber: "active-1",
          isMultipleCreditCard: false,
        },
        {
          id: "pm-2",
          identificationNumber: "active-2",
          isMultipleCreditCard: false,
        },
      ],
      limits: [
        {
          id: "limit-2",
          creditLineLimitType: "CREDITO_PIX",
          consolidationType: "CONSOLIDADO",
          identificationNumber: "active-2",
          lineName: "Limite Pix no Crédito",
          lineNameAdditionalInfo: null,
          isLimitFlexible: false,
          limitAmount: 250,
          limitAmountCurrency: "BRL",
          limitAmountReason: null,
          usedAmount: 25,
          usedAmountCurrency: "BRL",
          availableAmount: 225,
          availableAmountCurrency: "BRL",
          customizedLimitAmount: null,
          customizedLimitAmountCurrency: null,
        },
        {
          id: "limit-1",
          creditLineLimitType: "CREDITO_A_VISTA",
          consolidationType: "CONSOLIDADO",
          identificationNumber: "active-1",
          lineName: "Limite total",
          lineNameAdditionalInfo: null,
          isLimitFlexible: false,
          limitAmount: 1000,
          limitAmountCurrency: "BRL",
          limitAmountReason: null,
          usedAmount: 100,
          usedAmountCurrency: "BRL",
          availableAmount: 900,
          availableAmountCurrency: "BRL",
          customizedLimitAmount: null,
          customizedLimitAmountCurrency: null,
        },
      ],
    };

    expect(getCreditCardSummary(creditCard).logicalLimitGroupCount).toBe(2);
    expect(serializeCreditCard(creditCard).normalizedLimit).toEqual(
      expect.objectContaining({
        creditLineLimitType: "CREDITO_A_VISTA",
        consolidationType: "CONSOLIDADO",
        limitAmount: 1000,
        limitAmountCurrency: "BRL",
      })
    );
  });

  it("returns null when no limit matches an active payment method", () => {
    expect(
      normalizeCreditCardLimit({
        paymentMethod: [
          {
            identificationNumber: "active-1",
          },
        ],
        limits: [
          {
            id: "limit-1",
            creditLineLimitType: "CREDITO_A_VISTA",
            consolidationType: "CONSOLIDADO",
            identificationNumber: "inactive-1",
            lineName: "Limite total",
            lineNameAdditionalInfo: null,
            isLimitFlexible: false,
            limitAmount: 1000,
            limitAmountCurrency: "BRL",
            limitAmountReason: null,
            usedAmount: 100,
            usedAmountCurrency: "BRL",
            availableAmount: 900,
            availableAmountCurrency: "BRL",
            customizedLimitAmount: null,
            customizedLimitAmountCurrency: null,
          },
        ],
      })
    ).toEqual({
      normalizedLimit: null,
      logicalLimitGroupCount: 0,
    });
  });

  it("falls back to persisted limits when payment methods are unavailable", () => {
    expect(
      normalizeCreditCardLimit({
        paymentMethod: [],
        limits: [
          {
            id: "limit-2",
            creditLineLimitType: "CREDITO_PARCELADO",
            consolidationType: "INDIVIDUAL",
            identificationNumber: "inactive-2",
            lineName: "Limite parcelado",
            lineNameAdditionalInfo: null,
            isLimitFlexible: false,
            limitAmount: 800,
            limitAmountCurrency: "BRL",
            limitAmountReason: null,
            usedAmount: 100,
            usedAmountCurrency: "BRL",
            availableAmount: 700,
            availableAmountCurrency: "BRL",
            customizedLimitAmount: null,
            customizedLimitAmountCurrency: null,
          },
          {
            id: "limit-1",
            creditLineLimitType: "CREDITO_A_VISTA",
            consolidationType: "CONSOLIDADO",
            identificationNumber: "inactive-1",
            lineName: "Limite total",
            lineNameAdditionalInfo: null,
            isLimitFlexible: false,
            limitAmount: 1000,
            limitAmountCurrency: "BRL",
            limitAmountReason: null,
            usedAmount: 100,
            usedAmountCurrency: "BRL",
            availableAmount: 900,
            availableAmountCurrency: "BRL",
            customizedLimitAmount: null,
            customizedLimitAmountCurrency: null,
          },
          {
            id: "limit-3",
            creditLineLimitType: "CREDITO_A_VISTA",
            consolidationType: "CONSOLIDADO",
            identificationNumber: "inactive-3",
            lineName: "Limite total",
            lineNameAdditionalInfo: null,
            isLimitFlexible: false,
            limitAmount: 1000,
            limitAmountCurrency: "BRL",
            limitAmountReason: null,
            usedAmount: 100,
            usedAmountCurrency: "BRL",
            availableAmount: 900,
            availableAmountCurrency: "BRL",
            customizedLimitAmount: null,
            customizedLimitAmountCurrency: null,
          },
        ],
      })
    ).toEqual({
      normalizedLimit: {
        creditLineLimitType: "CREDITO_A_VISTA",
        consolidationType: "CONSOLIDADO",
        limitAmount: 1000,
        limitAmountCurrency: "BRL",
      },
      logicalLimitGroupCount: 2,
    });
  });
});
