import {
  buildSplitBalances,
  buildTransferPlan,
  computeMemberNetPositions,
} from "@/lib/expense-splitting/split-balances";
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
    shareBps: shareAmountCents > 0 ? 5000 : 0,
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

describe("split balance transfer plan", () => {
  it("builds the stable greedy transfer plan for a 3-member compensation chain", () => {
    const transfers = buildTransferPlan({
      netPositions: [
        { userId: "user-1", amountCents: -6000 },
        { userId: "user-2", amountCents: 2000 },
        { userId: "user-3", amountCents: 4000 },
      ],
      membersById: baseMembers,
    });

    expect(transfers).toEqual([
      expect.objectContaining({
        payerUserId: "user-1",
        recipientUserId: "user-3",
        amountCents: 4000,
      }),
      expect.objectContaining({
        payerUserId: "user-1",
        recipientUserId: "user-2",
        amountCents: 2000,
      }),
    ]);
  });

  it("computes member net positions across debits, credits, and settlements", () => {
    const splits = [
      makeSplit({
        id: "debit",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-1", 6000),
        ],
        totalCents: 6000,
        creditDebitType: "DEBITO",
      }),
      makeSplit({
        id: "credit",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-3", 2000),
        ],
        totalCents: 2000,
        creditDebitType: "CREDITO",
      }),
    ];

    const netPositions = computeMemberNetPositions({
      splits,
      settlements: [
        {
          payerUserId: "user-1",
          recipientUserId: "user-2",
          amountCents: 1000,
        },
      ],
    });

    expect(netPositions).toEqual(
      expect.arrayContaining([
        { userId: "user-1", amountCents: -5000 },
        { userId: "user-2", amountCents: 3000 },
        { userId: "user-3", amountCents: 2000 },
      ])
    );
  });

  it("flips direction when settlement exceeds original debt", () => {
    const splits = [
      makeSplit({
        id: "flip-direction",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", 0),
          makeParticipant("user-2", 4000),
        ],
        totalCents: 4000,
        creditDebitType: "DEBITO",
      }),
    ];

    const netPositions = computeMemberNetPositions({
      splits,
      settlements: [
        {
          payerUserId: "user-2",
          recipientUserId: "user-1",
          amountCents: 6000,
        },
      ],
    });

    expect(netPositions).toEqual(
      expect.arrayContaining([
        { userId: "user-2", amountCents: 2000 },
        { userId: "user-1", amountCents: -2000 },
      ])
    );
  });

  it("advances debtor and creditor pointers independently in a 4-member plan", () => {
    const transfers = buildTransferPlan({
      netPositions: [
        { userId: "user-1", amountCents: -5000 },
        { userId: "user-2", amountCents: -3000 },
        { userId: "user-3", amountCents: 4000 },
        { userId: "user-4", amountCents: 4000 },
      ],
      membersById: {
        ...baseMembers,
        "user-4": { id: "user-4", name: "Duda", email: "duda@test.com" },
      },
    });

    expect(transfers).toEqual([
      expect.objectContaining({
        payerUserId: "user-1",
        recipientUserId: "user-3",
        amountCents: 4000,
      }),
      expect.objectContaining({
        payerUserId: "user-1",
        recipientUserId: "user-4",
        amountCents: 1000,
      }),
      expect.objectContaining({
        payerUserId: "user-2",
        recipientUserId: "user-4",
        amountCents: 3000,
      }),
    ]);
  });

  it("returns the canonical current-user payable subset from the global plan", () => {
    const splits = [
      makeSplit({
        id: "global-plan",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-1", 6000),
          makeParticipant("user-3", 4000),
        ],
        totalCents: 10000,
        creditDebitType: "DEBITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [],
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.transfers).toEqual([
      expect.objectContaining({
        payerUserId: "user-1",
        recipientUserId: "user-2",
        amountCents: 6000,
      }),
      expect.objectContaining({
        payerUserId: "user-3",
        recipientUserId: "user-2",
        amountCents: 4000,
      }),
    ]);
    expect(result.currentUserPayableTransfers).toEqual([
      expect.objectContaining({
        payerUserId: "user-1",
        recipientUserId: "user-2",
        amountCents: 6000,
      }),
    ]);
    expect(result.currentUserBalanceView).toEqual({
      youOweTotalCents: 6000,
      owedToYouTotalCents: 0,
      youOwe: [
        expect.objectContaining({
          payerUserId: "user-1",
          recipientUserId: "user-2",
          amountCents: 6000,
        }),
      ],
      owedToYou: [],
      isSettledForCurrentUser: false,
    });
  });

  it("projects owed-to-you entries when the current user is the recipient", () => {
    const splits = [
      makeSplit({
        id: "owed-to-you-plan",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-1", 5000),
        ],
        totalCents: 5000,
        creditDebitType: "DEBITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [],
      currentUserId: "user-2",
      membersById: baseMembers,
    });

    expect(result.currentUserPayableTransfers).toEqual([]);
    expect(result.currentUserBalanceView).toEqual({
      youOweTotalCents: 0,
      owedToYouTotalCents: 5000,
      youOwe: [],
      owedToYou: [
        expect.objectContaining({
          payerUserId: "user-1",
          recipientUserId: "user-2",
          amountCents: 5000,
        }),
      ],
      isSettledForCurrentUser: false,
    });
  });

  it("projects a settled current-user view even when third-party transfers exist", () => {
    const splits = [
      makeSplit({
        id: "third-party-plan",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-3", 7000),
        ],
        totalCents: 7000,
        creditDebitType: "DEBITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [],
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.transfers).toEqual([
      expect.objectContaining({
        payerUserId: "user-3",
        recipientUserId: "user-2",
        amountCents: 7000,
      }),
    ]);
    expect(result.currentUserPayableTransfers).toEqual([]);
    expect(result.currentUserBalanceView).toEqual({
      youOweTotalCents: 0,
      owedToYouTotalCents: 0,
      youOwe: [],
      owedToYou: [],
      isSettledForCurrentUser: true,
    });
  });

  it("returns an empty current-user projection when currentUserId is null", () => {
    const splits = [
      makeSplit({
        id: "missing-current-user",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-1", 7000),
        ],
        totalCents: 7000,
        creditDebitType: "DEBITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [],
      currentUserId: null,
      membersById: baseMembers,
    });

    expect(result).toEqual({
      transfers: [],
      currentUserPayableTransfers: [],
      currentUserBalanceView: {
        youOweTotalCents: 0,
        owedToYouTotalCents: 0,
        youOwe: [],
        owedToYou: [],
        isSettledForCurrentUser: true,
      },
    });
  });

  it("returns an empty plan for zero global net positions", () => {
    const splits = [
      makeSplit({
        id: "cycle-a",
        payerId: "user-1",
        participants: [
          makeParticipant("user-1", 0),
          makeParticipant("user-2", 5000),
        ],
        totalCents: 5000,
        creditDebitType: "DEBITO",
      }),
      makeSplit({
        id: "cycle-b",
        payerId: "user-2",
        participants: [
          makeParticipant("user-2", 0),
          makeParticipant("user-1", 5000),
        ],
        totalCents: 5000,
        creditDebitType: "DEBITO",
      }),
    ];

    const result = buildSplitBalances({
      splits,
      settlements: [],
      currentUserId: "user-1",
      membersById: baseMembers,
    });

    expect(result.transfers).toEqual([]);
    expect(result.currentUserPayableTransfers).toEqual([]);
    expect(result.currentUserBalanceView).toEqual({
      youOweTotalCents: 0,
      owedToYouTotalCents: 0,
      youOwe: [],
      owedToYou: [],
      isSettledForCurrentUser: true,
    });
  });
});
