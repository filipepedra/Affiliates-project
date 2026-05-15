import {
  identifyBillPayment,
  processBillPayments,
  type BillPaymentProviderScope,
  type UnifiedTransaction,
} from "./bill-payment-identifier";
import { buildProviderScopeByTransactionId } from "./bill-payment-provider-scope";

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

  it("marks Itaú account PAG CARTAO aliases", () => {
    expect(
      identify(
        {
          sourceType: "account",
          transactionName: "PAG CARTAO CREDITO ITAU",
          creditDebitType: "DEBITO",
          transactionType: null,
        },
        "itau"
      )
    ).toBe(true);
  });

  it.each([
    "ITAU BLACK  3115-2097",
    "ITAU VISA     3115-2097",
    "ITAU PLATINUM 12345678",
    "ITAU GOLD 0001-0002",
    "ITAU UNICLASS 1234",
    "ITAU SIGNATURE 9999",
  ])(
    "marks Itaú account DEBITO card-product+digits alias %s as bill payment",
    transactionName => {
      expect(
        identify(
          {
            sourceType: "account",
            transactionName,
            creditDebitType: "DEBITO",
            transactionType: null,
          },
          "itau"
        )
      ).toBe(true);
    }
  );

  it.each([
    "ITAU SEGUROS", // no card product + no digits
    "ITAU INVESTIMENTOS", // no card product
    "TARIFA ITAU BLACK", // does not start with ITAU
    "ITAU BLACK CONSULTA", // card product without PAN-shaped digits
    "ITAU BLACKWALL 1234", // word-boundary: BLACK is not a prefix of BLACKWALL
    "ITAU VISAO 1234", // word-boundary: VISA is not a prefix of VISAO
    "ITAU VISA PIX 1000,00", // PIX amount has comma, not a card suffix
  ])(
    "does not mark non-card Itaú-themed DEBITO %s as bill payment",
    transactionName => {
      expect(
        identify(
          {
            sourceType: "account",
            transactionName,
            creditDebitType: "DEBITO",
            transactionType: null,
          },
          "itau"
        )
      ).toBe(false);
    }
  );

  it("does not mark ITAU BLACK card-product+digits as bill payment when creditDebitType is CREDITO", () => {
    expect(
      identify(
        {
          sourceType: "account",
          transactionName: "ITAU BLACK  3115-2097",
          creditDebitType: "CREDITO",
          transactionType: null,
        },
        "itau"
      )
    ).toBe(false);
  });

  it("does not mark ITAU BLACK card-product+digits as bill payment when providerScope is not itau", () => {
    expect(
      identify(
        {
          sourceType: "account",
          transactionName: "ITAU BLACK  3115-2097",
          creditDebitType: "DEBITO",
          transactionType: null,
        },
        "other"
      )
    ).toBe(false);
  });

  it.each(["FATURA PAGA ITAU PLATINU", "FATURA PAGA UNICLASS MUL"])(
    "marks Itaú production account debit alias %s",
    transactionName => {
      expect(
        identify(
          {
            sourceType: "account",
            transactionName,
            creditDebitType: "DEBITO",
            transactionType: null,
          },
          "itau"
        )
      ).toBe(true);
    }
  );

  it("marks Itaú credit-card CREDITO payment balance artifacts", () => {
    expect(
      identify(
        {
          sourceType: "credit_card",
          transactionName: "PAGAMENTO COM SALDO",
          creditDebitType: "CREDITO",
          transactionType: "OUTROS",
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

  it("does not mark generic Itaú CREDITO rows that only mention fatura", () => {
    expect(
      identify(
        {
          sourceType: "credit_card",
          transactionName: "AJUSTE REFERENTE FATURA ANTERIOR",
          creditDebitType: "CREDITO",
          transactionType: "OUTROS",
        },
        "itau"
      )
    ).toBe(false);
  });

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

  it("uses scoped provider keys when processing colliding transaction ids", () => {
    const [accountRow, cardRow] = processBillPayments(
      [
        transaction({
          sourceType: "account",
          accountDbId: "account-db-1",
          accountId: "shared-external-account",
          transactionId: "shared-id",
          transactionName: "DEB AUT CARTAO ITAU",
          creditDebitType: "DEBITO",
          transactionType: null,
        }),
        transaction({
          sourceType: "credit_card",
          accountId: "card-1",
          transactionId: "shared-id",
          transactionName: "TOTAL FATURA ITAUCARD",
          creditDebitType: "CREDITO",
          transactionType: "OUTROS",
        }),
      ],
      {
        providerScopeByTransactionId: new Map([
          ["account:account-db-1:shared-id", "other"],
          ["credit_card:card-1:shared-id", "itau"],
        ]),
      }
    );

    expect(accountRow.isBillPayment).toBe(false);
    expect(cardRow.isBillPayment).toBe(true);
  });

  it("keeps provider scope separate for same provider transaction id across bank accounts", () => {
    const transactions = [
      transaction({
        sourceType: "account",
        accountDbId: "account-db-itau",
        accountId: "same-external-id",
        transactionId: "same-provider-tx",
        transactionName: "DEB AUT CARTAO ITAU",
        creditDebitType: "DEBITO",
        transactionType: null,
        bankName: "Itaú",
      }),
      transaction({
        sourceType: "account",
        accountDbId: "account-db-other",
        accountId: "same-external-id",
        transactionId: "same-provider-tx",
        transactionName: "DEB AUT CARTAO ITAU",
        creditDebitType: "DEBITO",
        transactionType: null,
        bankName: "Other Bank",
      }),
    ];

    const [itauRow, otherRow] = processBillPayments(transactions, {
      providerScopeByTransactionId:
        buildProviderScopeByTransactionId(transactions),
    });

    expect(itauRow.isBillPayment).toBe(true);
    expect(otherRow.isBillPayment).toBe(false);
  });
});
