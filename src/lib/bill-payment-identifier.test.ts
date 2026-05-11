import {
  identifyBillPayment,
  type BillPaymentProviderScope,
  type UnifiedTransaction,
} from "./bill-payment-identifier";

function transaction(
  overrides: Partial<UnifiedTransaction> = {}
): UnifiedTransaction {
  return {
    sourceType: "credit_card",
    transactionId: "tx-1",
    transactionName: "COMPRA MERCADO",
    amount: 100,
    currency: "BRL",
    transactionDate: new Date("2026-04-10T00:00:00Z"),
    transactionDateTime: new Date("2026-04-10T00:00:00Z"),
    creditDebitType: "DEBITO",
    transactionType: "COMPRA",
    paymentType: null,
    payeeMcc: null,
    chargeNumber: null,
    chargeIdentificator: null,
    otherCreditsType: null,
    feeType: null,
    isInstallment: false,
    userId: "user-1",
    accountId: "account-1",
    bankName: "Itaú",
    sameHolder: false,
    partiePersonType: null,
    partieCnpjCpf: null,
    monthYear: "2026-04",
    dayOfWeek: 5,
    amountAbs: 100,
    isBillPayment: false,
    ...overrides,
  };
}

function identify(
  overrides: Partial<UnifiedTransaction>,
  providerScope?: BillPaymentProviderScope
) {
  return identifyBillPayment(transaction(overrides), { providerScope });
}

describe("identifyBillPayment", () => {
  it("keeps the existing global credit-card PAGAMENTO CREDITO rule", () => {
    expect(
      identify({
        sourceType: "credit_card",
        transactionName: "PAGAMENTO",
        creditDebitType: "CREDITO",
        transactionType: "PAGAMENTO",
      })
    ).toBe(true);
  });

  it("marks Itaú credit-card CREDITO bill-total names even when transactionType is not PAGAMENTO", () => {
    expect(
      identify(
        {
          sourceType: "credit_card",
          transactionName: "TOTAL FATURA ITAUCARD",
          creditDebitType: "CREDITO",
          transactionType: "OUTROS",
        },
        "itau"
      )
    ).toBe(true);
  });

  it("marks Itaú account DEBITO card-payment aliases", () => {
    expect(
      identify(
        {
          sourceType: "account",
          transactionName: "DEB AUT CARTAO ITAU",
          creditDebitType: "DEBITO",
          transactionType: null,
        },
        "itau"
      )
    ).toBe(true);
  });

  it("does not apply Itaú-specific names to non-Itaú rows", () => {
    expect(
      identify(
        {
          sourceType: "account",
          transactionName: "DEB AUT CARTAO ITAU",
          creditDebitType: "DEBITO",
          transactionType: null,
        },
        "other"
      )
    ).toBe(false);
  });

  it.each(["CASHBACK ITAUCARD", "ESTORNO COMPRA", "REEMBOLSO PROMOCIONAL"])(
    "keeps Itaú credit-card CREDITO %s rows as normal transactions",
    transactionName => {
      expect(
        identify(
          {
            sourceType: "credit_card",
            transactionName,
            creditDebitType: "CREDITO",
            transactionType: "OUTROS",
          },
          "itau"
        )
      ).toBe(false);
    }
  );

  it("does not mark Itaú credit-card DEBITO purchases as bill payments", () => {
    expect(
      identify(
        {
          sourceType: "credit_card",
          transactionName: "COMPRA MERCADO FATURADA",
          creditDebitType: "DEBITO",
          transactionType: "COMPRA",
        },
        "itau"
      )
    ).toBe(false);
  });
});
