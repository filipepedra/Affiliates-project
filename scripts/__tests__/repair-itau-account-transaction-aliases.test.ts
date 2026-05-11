import {
  findDuplicatePairs,
  pickCanonical,
} from "../repair-itau-account-transaction-aliases";

type RepairRow = Parameters<typeof findDuplicatePairs>[0][number];

function buildRow(overrides: Record<string, unknown> = {}): RepairRow {
  const createdAt =
    (overrides.createdAt as Date) ?? new Date("2026-05-04T10:00:00.000Z");
  const transactionDateTime =
    (overrides.transactionDateTime as Date) ??
    new Date("2026-05-04T10:00:00.000Z");

  return {
    id: overrides.id ?? "row-1",
    transactionId: overrides.transactionId ?? "tx-1",
    providerDedupeKey: overrides.providerDedupeKey ?? null,
    providerTransactionIds: overrides.providerTransactionIds ?? [],
    createdAt,
    updatedAt: createdAt,
    completedAuthorisedPaymentType:
      overrides.completedAuthorisedPaymentType ?? "TRANSACAO_PROCESSANDO",
    creditDebitType: overrides.creditDebitType ?? "CREDITO",
    transactionName: overrides.transactionName ?? "REMUNERACAO/SALARIO",
    type: overrides.type ?? "FOLHA_PAGAMENTO",
    amount: overrides.amount ?? 8644.62,
    currency: overrides.currency ?? "BRL",
    transactionDateTime,
    partieCnpjCpf: null,
    partiePersonType: null,
    partieCompeCode: null,
    partieBranchCode: null,
    partieNumber: null,
    partieCheckDigit: null,
    accountId: overrides.accountId ?? "acc-1",
    account: {
      brandName: overrides.brandName ?? "Itaú",
      userAccesses: [
        {
          userId: "user-1",
          consent: { organizationName: overrides.organizationName ?? "Itaú" },
        },
      ],
      _count: { userAccesses: 1 },
    },
  } as RepairRow;
}

describe("repair Itaú account transaction aliases helpers", () => {
  it("picks the oldest created row as canonical", () => {
    const older = buildRow({
      id: "older",
      transactionId: "older-tx",
      createdAt: new Date("2026-05-04T10:00:00.000Z"),
    });
    const newer = buildRow({
      id: "newer",
      transactionId: "newer-tx",
      createdAt: new Date("2026-05-04T11:00:00.000Z"),
    });

    expect(pickCanonical(newer, older)).toEqual({
      canonical: older,
      duplicate: newer,
    });
  });

  it("finds one strong processing/settled pair and does not reuse rows", () => {
    const processing = buildRow({ id: "processing", transactionId: "tx-p" });
    const settled = buildRow({
      id: "settled",
      transactionId: "tx-s",
      completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
      transactionDateTime: new Date("2026-05-04T12:00:00.000Z"),
    });
    const secondSettled = buildRow({
      id: "settled-2",
      transactionId: "tx-s-2",
      completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
      transactionDateTime: new Date("2026-05-04T13:00:00.000Z"),
    });

    const pairs = findDuplicatePairs(
      [processing, settled, secondSettled],
      "user-1"
    );

    expect(pairs).toHaveLength(1);
    expect(pairs[0].canonical.id).toBe("processing");
    expect(pairs[0].duplicate.id).toBe("settled");
  });

  it("ignores pairs outside the 48 hour scan window", () => {
    const processing = buildRow({ id: "processing", transactionId: "tx-p" });
    const settled = buildRow({
      id: "settled",
      transactionId: "tx-s",
      completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
      transactionDateTime: new Date("2026-05-06T10:00:01.000Z"),
    });

    expect(findDuplicatePairs([processing, settled], "user-1")).toHaveLength(0);
  });
});
