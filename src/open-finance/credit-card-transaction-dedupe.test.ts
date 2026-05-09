import {
  buildCreditCardProviderDedupeKey,
  isItauProvider,
  mergeProviderTransactionIds,
} from "./credit-card-transaction-dedupe";

describe("credit-card transaction provider dedupe", () => {
  it("buildsSameItauKeyFor02A02FAliases", () => {
    const first = buildCreditCardProviderDedupeKey({
      providerName: "Itaú Unibanco",
      transactionId: "02A12345678901234567890ABCDEFGH",
    });
    const second = buildCreditCardProviderDedupeKey({
      providerName: "Itau Unibanco",
      transactionId: "02F12345678901234567890HGFEDCBA",
    });

    expect(first).toBe("itau:02:12345678901234567890");
    expect(second).toBe(first);
  });

  it("keepsUnknownItauPatternRaw", () => {
    expect(
      buildCreditCardProviderDedupeKey({
        providerName: "Itaú",
        transactionId: "other-provider-format",
      })
    ).toBe("other-provider-format");
  });

  it("keepsNonItauRawTransactionIdsDistinct", () => {
    const first = buildCreditCardProviderDedupeKey({
      providerName: "Nubank",
      transactionId: "02A12345678901234567890ABCDEFGH",
    });
    const second = buildCreditCardProviderDedupeKey({
      providerName: "Nubank",
      transactionId: "02F12345678901234567890HGFEDCBA",
    });

    expect(first).toBe("02A12345678901234567890ABCDEFGH");
    expect(second).toBe("02F12345678901234567890HGFEDCBA");
  });

  it("detectsItauProviderWithoutDiacritics", () => {
    expect(isItauProvider("Itau Unibanco")).toBe(true);
    expect(isItauProvider("Itaú Unibanco")).toBe(true);
    expect(isItauProvider("Banco do Brasil")).toBe(false);
  });

  it("mergesProviderTransactionIdsUniquely", () => {
    expect(mergeProviderTransactionIds(["tx-1", "tx-2"], "tx-2")).toEqual([
      "tx-1",
      "tx-2",
    ]);
    expect(mergeProviderTransactionIds(["tx-1"], "tx-2")).toEqual([
      "tx-1",
      "tx-2",
    ]);
  });
});
