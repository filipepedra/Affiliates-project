import { buildSplitBalances } from "@/lib/expense-splitting/split-balances";
import type {
  GroupMemberUser,
  TransactionSplit,
  TransactionSplitParticipant,
} from "@/lib/expense-splitting/types";

const baseMembers: Record<string, GroupMemberUser> = {
  "user-1": { id: "user-1", name: "Ana", email: "ana@test.com" },
  "user-2": { id: "user-2", name: "Bia", email: "bia@test.com" },
  "user-3": { id: "user-3", name: "Caio", email: "caio@test.com" },
};

function makeParticipant(
  userId: string,
  shareAmountCents: number
): TransactionSplitParticipant {
  return {
    id: `${userId}-participant`,
    userId,
    shareBps: 5000,
    shareAmountCents,
    user: baseMembers[userId],
  };
}

function makeSplit({
  id,
  payerId,
  participants,
  totalCents = 10000,
  creditDebitType = "DEBITO",
}: {
  id: string;
  payerId: string;
  participants: TransactionSplitParticipant[];
  totalCents?: number;
  creditDebitType?: "DEBITO" | "CREDITO";
}): TransactionSplit {
  return {
    id,
    groupId: "group-1",
    unifiedTransactionId: `txn-${id}`,
    createdByUserId: payerId,
    createdAt: new Date(),
    voidedAt: null,
    group: { id: "group-1", name: "Grupo", icon: null },
    participants,
    unifiedTransaction: {
      id: `txn-${id}`,
      userId: payerId,
      transactionName: "Pagamento",
      amount: totalCents / 100,
      brazilianAmount: null,
      currency: "BRL",
      transactionDateTime: new Date(),
      creditDebitType,
    },
  };
}

function makeSettlement({
  payerUserId,
  recipientUserId,
  amountCents,
}: {
  payerUserId: string;
  recipientUserId: string;
  amountCents: number;
}) {
  return {
    payerUserId,
    recipientUserId,
    amountCents,
  };
}

describe("buildSplitBalances", () => {
  it("adds participant shares to owedToYou when current user is payer", () => {
    const user1ShareCents = 2000;
    const user2ShareCents = 7980;
    const totalCents = 15960;
    const splits = [
      makeSplit({
        id: "1",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", user1ShareCents),
          makeParticipant("user-2", user2ShareCents),
        ],
        totalCents,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.owedToYouTotalCents).toBe(user2ShareCents);
    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0].userId).toBe("user-2");
    expect(result.owedToYou[0].amountCents).toBe(user2ShareCents);
  });

  it("treats a single 100% debit participant as owing the full amount to the payer", () => {
    const totalCents = 10000;
    const splits = [
      makeSplit({
        id: "single-positive-debit",
        payerId: "user-1",
        participants: [makeParticipant("user-2", totalCents)],
        totalCents,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(0);
    expect(result.owedToYouTotalCents).toBe(totalCents);
    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0]).toMatchObject({
      userId: "user-2",
      amountCents: totalCents,
    });
  });

  it("adds current user share to youOwe when someone else is payer", () => {
    const user1ShareCents = 2500;
    const user2ShareCents = 2500;
    const totalCents = 5000;
    const splits = [
      makeSplit({
        id: "2",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", user1ShareCents),
          makeParticipant("user-2", user2ShareCents),
        ],
        totalCents,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(user1ShareCents);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].userId).toBe("user-2");
    expect(result.youOwe[0].amountCents).toBe(user1ShareCents);
  });

  it("aggregates multiple splits for the same member", () => {
    const firstShareCents = 1000;
    const secondShareCents = 3000;
    const splits = [
      makeSplit({
        id: "3",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", firstShareCents),
          makeParticipant("user-2", firstShareCents),
        ],
        totalCents: 2000,
      }),
      makeSplit({
        id: "4",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", secondShareCents),
          makeParticipant("user-2", secondShareCents),
        ],
        totalCents: 6000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(firstShareCents + secondShareCents);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].amountCents).toBe(
      firstShareCents + secondShareCents
    );
  });

  it("ignores splits without current user participation", () => {
    const shareCents = 1000;
    const splits = [
      makeSplit({
        id: "5",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", shareCents),
          makeParticipant("user-3", shareCents),
        ],
        totalCents: 2000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(0);
    expect(result.owedToYouTotalCents).toBe(0);
    expect(result.youOwe).toHaveLength(0);
    expect(result.owedToYou).toHaveLength(0);
  });

  it("nets balances so users appear only once", () => {
    const firstShareCents = 1000;
    const secondShareCents = 400;
    const splits = [
      makeSplit({
        id: "6",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", firstShareCents),
          makeParticipant("user-2", firstShareCents),
        ],
        totalCents: 2000,
      }),
      makeSplit({
        id: "7",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", secondShareCents),
          makeParticipant("user-2", secondShareCents),
        ],
        totalCents: 800,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOwe).toHaveLength(0);
    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0].userId).toBe("user-2");
    expect(result.owedToYou[0].amountCents).toBe(
      firstShareCents - secondShareCents
    );
  });

  it("adds participant shares to youOwe when current user receives a credit", () => {
    const user1ShareCents = 4000;
    const user2ShareCents = 4000;
    const splits = [
      makeSplit({
        id: "8",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", user1ShareCents),
          makeParticipant("user-2", user2ShareCents),
        ],
        totalCents: 8000,
        creditDebitType: "CREDITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(user2ShareCents);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].userId).toBe("user-2");
    expect(result.youOwe[0].amountCents).toBe(user2ShareCents);
  });

  it("uses only the other member share when current user receives a partial credit", () => {
    const user1ShareCents = 6000;
    const user2ShareCents = 2000;
    const splits = [
      makeSplit({
        id: "8b",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", user1ShareCents),
          makeParticipant("user-2", user2ShareCents),
        ],
        totalCents: 8000,
        creditDebitType: "CREDITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(user2ShareCents);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].userId).toBe("user-2");
    expect(result.youOwe[0].amountCents).toBe(user2ShareCents);
  });

  it("adds the full participant share when current user receives a credit allocated entirely to the other member", () => {
    const user1ShareCents = 0;
    const user2ShareCents = 8000;
    const splits = [
      makeSplit({
        id: "8c",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", user1ShareCents),
          makeParticipant("user-2", user2ShareCents),
        ],
        totalCents: 8000,
        creditDebitType: "CREDITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(user2ShareCents);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].userId).toBe("user-2");
    expect(result.youOwe[0].amountCents).toBe(user2ShareCents);
  });

  it("adds current user share to owedToYou when someone else receives a credit", () => {
    const user1ShareCents = 4000;
    const user2ShareCents = 4000;
    const splits = [
      makeSplit({
        id: "9",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", user1ShareCents),
          makeParticipant("user-2", user2ShareCents),
        ],
        totalCents: 8000,
        creditDebitType: "CREDITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.owedToYouTotalCents).toBe(user1ShareCents);
    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0].userId).toBe("user-2");
    expect(result.owedToYou[0].amountCents).toBe(user1ShareCents);
  });

  it("aggregates debit and credit splits together before netting balances", () => {
    const debitShareCents = 3000;
    const creditShareCents = 1200;
    const splits = [
      makeSplit({
        id: "10",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", debitShareCents),
          makeParticipant("user-2", debitShareCents),
        ],
        totalCents: 6000,
        creditDebitType: "DEBITO",
      }),
      makeSplit({
        id: "11",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", creditShareCents),
          makeParticipant("user-2", creditShareCents),
        ],
        totalCents: 2400,
        creditDebitType: "CREDITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOwe).toHaveLength(1);
    expect(result.owedToYou).toHaveLength(0);
    expect(result.youOwe[0].userId).toBe("user-2");
    expect(result.youOwe[0].amountCents).toBe(
      debitShareCents - creditShareCents
    );
  });

  it("nets to zero when debit and credit cancel out for the same member pair", () => {
    const shareCents = 2500;
    const splits = [
      makeSplit({
        id: "12",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", shareCents),
          makeParticipant("user-2", shareCents),
        ],
        totalCents: 5000,
        creditDebitType: "DEBITO",
      }),
      makeSplit({
        id: "13",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", shareCents),
          makeParticipant("user-2", shareCents),
        ],
        totalCents: 5000,
        creditDebitType: "CREDITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(0);
    expect(result.owedToYouTotalCents).toBe(0);
    expect(result.youOwe).toHaveLength(0);
    expect(result.owedToYou).toHaveLength(0);
  });

  it("settlement reduces debt", () => {
    const splits = [
      makeSplit({
        id: "14",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", 5000),
          makeParticipant("user-2", 5000),
        ],
        totalCents: 10000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [
        makeSettlement({
          payerUserId: "user-1",
          recipientUserId: "user-2",
          amountCents: 2000,
        }),
      ],
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].amountCents).toBe(3000);
  });

  it("settlement reduces credit", () => {
    const splits = [
      makeSplit({
        id: "15",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", 5000),
          makeParticipant("user-2", 5000),
        ],
        totalCents: 10000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [
        makeSettlement({
          payerUserId: "user-2",
          recipientUserId: "user-1",
          amountCents: 2000,
        }),
      ],
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0].amountCents).toBe(3000);
  });

  it("creates settlement and flips the balance direction when payment exceeds debt", () => {
    const splits = [
      makeSplit({
        id: "16",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", 5000),
          makeParticipant("user-2", 5000),
        ],
        totalCents: 10000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [
        makeSettlement({
          payerUserId: "user-1",
          recipientUserId: "user-2",
          amountCents: 8000,
        }),
      ],
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOwe).toHaveLength(0);
    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0].userId).toBe("user-2");
    expect(result.owedToYou[0].amountCents).toBe(3000);
  });
});
