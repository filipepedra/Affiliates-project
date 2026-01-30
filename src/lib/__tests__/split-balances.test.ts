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
}: {
  id: string;
  payerId: string;
  participants: TransactionSplitParticipant[];
  totalCents?: number;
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
      creditDebitType: "DEBITO",
    },
  };
}

describe("buildSplitBalances", () => {
  it("adds participant shares to owedToYou when current user is payer", () => {
    const splits = [
      makeSplit({
        id: "1",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", 2000),
          makeParticipant("user-2", 7980),
        ],
        totalCents: 15960,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.owedToYouTotalCents).toBe(15960);
    expect(result.owedToYou).toHaveLength(1);
    expect(result.owedToYou[0].userId).toBe("user-2");
    expect(result.owedToYou[0].amountCents).toBe(15960);
  });

  it("adds current user share to youOwe when someone else is payer", () => {
    const splits = [
      makeSplit({
        id: "2",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", 2500),
          makeParticipant("user-2", 2500),
        ],
        totalCents: 5000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(5000);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].userId).toBe("user-2");
    expect(result.youOwe[0].amountCents).toBe(5000);
  });

  it("aggregates multiple splits for the same member", () => {
    const splits = [
      makeSplit({
        id: "3",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", 1000),
          makeParticipant("user-2", 1000),
        ],
        totalCents: 2000,
      }),
      makeSplit({
        id: "4",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", 3000),
          makeParticipant("user-2", 3000),
        ],
        totalCents: 6000,
      }),
    ];

    const result = buildSplitBalances({
      splits,
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.youOweTotalCents).toBe(8000);
    expect(result.youOwe).toHaveLength(1);
    expect(result.youOwe[0].amountCents).toBe(8000);
  });

  it("ignores splits without current user participation", () => {
    const splits = [
      makeSplit({
        id: "5",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 1000),
          makeParticipant("user-3", 1000),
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
    const splits = [
      makeSplit({
        id: "6",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", 1000),
          makeParticipant("user-2", 1000),
        ],
        totalCents: 2000,
      }),
      makeSplit({
        id: "7",
        payerId: "user-2",
        participants: [
          makeParticipant("user-1", 400),
          makeParticipant("user-2", 400),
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
    expect(result.owedToYou[0].amountCents).toBe(1200);
  });
});
