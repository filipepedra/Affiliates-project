import {
  transformDbSplits,
  type DbUserSplit,
} from "@/lib/serializers/user-splits";

function makeSplit(
  creditDebitType: string,
  overrides?: Partial<DbUserSplit>
): DbUserSplit {
  return {
    id: `split-${creditDebitType}`,
    groupId: "group-1",
    group: {
      id: "group-1",
      name: "Grupo",
      icon: null,
    },
    participants: [
      {
        id: "participant-1",
        splitId: "split-1",
        userId: "user-1",
        shareBps: 5000,
        shareAmountCents: 1500,
        user: {
          id: "user-1",
          name: "Owner",
          email: "owner@test.com",
        },
      },
      {
        id: "participant-2",
        splitId: "split-1",
        userId: "user-2",
        shareBps: 5000,
        shareAmountCents: 1500,
        user: {
          id: "user-2",
          name: "Member",
          email: "member@test.com",
        },
      },
    ],
    unifiedTransaction: {
      id: `tx-${creditDebitType}`,
      userId: "user-1",
      transactionName: "Transacao",
      amount: 30,
      brazilianAmount: null,
      currency: "BRL",
      transactionDateTime: new Date("2026-03-01T00:00:00.000Z"),
      transactionDate: new Date("2026-03-01T00:00:00.000Z"),
      creditDebitType,
      category: "alimentacao",
    },
    ...(overrides ?? {}),
  } as unknown as DbUserSplit;
}

describe("transformDbSplits", () => {
  it("keeps CREDITO splits in the serialized output", () => {
    const result = transformDbSplits([makeSplit("CREDITO")], {
      userId: "user-1",
      logPrefix: "[test]",
    });

    expect(result).toHaveLength(1);
    expect(result[0].creditDebitType).toBe("CREDITO");
  });

  it("keeps DEBITO splits in the serialized output", () => {
    const result = transformDbSplits([makeSplit("DEBITO")], {
      userId: "user-1",
      logPrefix: "[test]",
    });

    expect(result).toHaveLength(1);
    expect(result[0].creditDebitType).toBe("DEBITO");
  });

  it("drops unsupported transaction types", () => {
    const result = transformDbSplits([makeSplit("PIX")], {
      userId: "user-1",
      logPrefix: "[test]",
    });

    expect(result).toEqual([]);
  });

  it("normalizes legacy uncategorized values for API output", () => {
    const result = transformDbSplits(
      [
        makeSplit("DEBITO", {
          unifiedTransaction: {
            ...makeSplit("DEBITO").unifiedTransaction,
            category: "__UNCATEGORIZED__",
          },
        }),
      ],
      {
        userId: "user-1",
        logPrefix: "[test]",
      }
    );

    expect(result).toHaveLength(1);
    expect(result[0].category).toBe("Outros");
  });

  it("normalizes null category to Outros for display-safe output", () => {
    const result = transformDbSplits(
      [
        makeSplit("DEBITO", {
          unifiedTransaction: {
            ...makeSplit("DEBITO").unifiedTransaction,
            category: null,
          },
        }),
      ],
      {
        userId: "user-1",
        logPrefix: "[test]",
      }
    );

    expect(result).toHaveLength(1);
    expect(result[0].category).toBe("Outros");
  });
});
