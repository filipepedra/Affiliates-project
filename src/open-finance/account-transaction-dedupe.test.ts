import {
  buildItauAccountProviderDedupeKey,
  isItauAccountProvider,
  mergeProviderTransactionIds,
  preferItauAccountAliasData,
  shouldMergeItauAccountAlias,
} from "./account-transaction-dedupe";

const baseExisting = {
  accountId: "acc-1",
  transactionName: "REMUNERACAO/SALARIO",
  amount: 8644.62,
  currency: "BRL",
  creditDebitType: "CREDITO" as const,
  type: "FOLHA_PAGAMENTO",
  completedAuthorisedPaymentType: "TRANSACAO_PROCESSANDO",
  transactionDateTime: new Date("2026-05-04T10:00:00.000Z"),
};

const baseIncoming = {
  ...baseExisting,
  completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
  transactionDateTime: new Date("2026-05-05T09:00:00.000Z"),
};

describe("account transaction provider dedupe", () => {
  it("detects Itaú providers with or without diacritics", () => {
    expect(isItauAccountProvider("Itaú Unibanco")).toBe(true);
    expect(isItauAccountProvider("Itau Unibanco")).toBe(true);
    expect(isItauAccountProvider("Banco do Brasil")).toBe(false);
  });

  it("merges only strong Itaú processing/settled aliases", () => {
    expect(
      shouldMergeItauAccountAlias({
        providerName: "Itaú Unibanco",
        existing: baseExisting,
        incoming: baseIncoming,
      })
    ).toBe(true);
  });

  it("does not merge non-Itaú transactions with matching natural fields", () => {
    expect(
      shouldMergeItauAccountAlias({
        providerName: "Banco do Brasil",
        existing: baseExisting,
        incoming: baseIncoming,
      })
    ).toBe(false);
  });

  it("does not merge two settled Itaú credits", () => {
    expect(
      shouldMergeItauAccountAlias({
        providerName: "Itaú",
        existing: {
          ...baseExisting,
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
        },
        incoming: baseIncoming,
      })
    ).toBe(false);
  });

  it("does not merge aliases outside the 48 hour window", () => {
    expect(
      shouldMergeItauAccountAlias({
        providerName: "Itaú",
        existing: baseExisting,
        incoming: {
          ...baseIncoming,
          transactionDateTime: new Date("2026-05-07T10:00:01.000Z"),
        },
      })
    ).toBe(false);
  });

  it("builds provider keys scoped to account and canonical UTC day", () => {
    expect(
      buildItauAccountProviderDedupeKey(
        baseExisting,
        new Date("2026-05-04T10:00:00.000Z")
      )
    ).toBe(
      "itau-account-alias|acc-1|2026-05-04|8644.62|BRL|CREDITO|FOLHA_PAGAMENTO|REMUNERACAO SALARIO"
    );
  });

  it("merges provider transaction ids uniquely", () => {
    expect(mergeProviderTransactionIds(["tx-1", "tx-2"], "tx-2")).toEqual([
      "tx-1",
      "tx-2",
    ]);
    expect(mergeProviderTransactionIds(["tx-1"], "tx-2")).toEqual([
      "tx-1",
      "tx-2",
    ]);
  });

  it("prefers settled data regardless of arrival order", () => {
    expect(
      preferItauAccountAliasData(baseExisting, {
        ...baseIncoming,
        transactionName: "REMUNERACAO/SALARIO EFETIVADO",
      }).transactionName
    ).toBe("REMUNERACAO/SALARIO EFETIVADO");

    expect(
      preferItauAccountAliasData(
        {
          ...baseIncoming,
          transactionName: "REMUNERACAO/SALARIO EFETIVADO",
        },
        baseExisting
      ).transactionName
    ).toBe("REMUNERACAO/SALARIO EFETIVADO");
  });
});
