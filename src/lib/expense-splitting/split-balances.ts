export type SplitBalanceEntry = {
  userId: string;
  name: string;
  imageUrl: string | null;
  amountCents: number;
};

export type SplitBalances = {
  youOweTotalCents: number;
  owedToYouTotalCents: number;
  youOwe: SplitBalanceEntry[];
  owedToYou: SplitBalanceEntry[];
};

type BuildSplitBalancesArgs = {
  splits: Array<{
    participants: Array<{
      userId: string;
      shareAmountCents: number;
    }>;
    unifiedTransaction: {
      userId: string;
      creditDebitType: string | null;
    };
  }>;
  settlements?: Array<{
    payerUserId: string;
    recipientUserId: string;
    amountCents: number;
  }>;
  currentUserId: string | null | undefined;
  membersById: Record<
    string,
    | {
        id: string;
        name: string | null;
        email?: string | null;
        imageUrl?: string | null;
      }
    | undefined
  >;
};

function buildEntry(
  userId: string,
  amountCents: number,
  membersById: BuildSplitBalancesArgs["membersById"]
) {
  const member = membersById[userId];
  return {
    userId,
    name: member?.name || member?.email || "Membro",
    imageUrl: member?.imageUrl ?? null,
    amountCents,
  };
}

export function buildSplitBalances({
  splits,
  settlements = [],
  currentUserId,
  membersById,
}: BuildSplitBalancesArgs): SplitBalances {
  if (!currentUserId) {
    return {
      youOweTotalCents: 0,
      owedToYouTotalCents: 0,
      youOwe: [],
      owedToYou: [],
    };
  }

  const netByUserId = new Map<string, number>();

  splits.forEach(split => {
    const payerId = split.unifiedTransaction.userId;
    const isCreditTransaction =
      split.unifiedTransaction.creditDebitType === "CREDITO";
    if (split.participants.length === 0) {
      return;
    }

    if (payerId === currentUserId) {
      split.participants.forEach(participant => {
        if (participant.userId === currentUserId) {
          return;
        }
        const participantShareCents = participant.shareAmountCents ?? 0;
        if (participantShareCents === 0) {
          return;
        }
        const prev = netByUserId.get(participant.userId) ?? 0;
        netByUserId.set(
          participant.userId,
          prev + participantShareCents * (isCreditTransaction ? -1 : 1)
        );
      });
      return;
    }

    const currentParticipantIndex = split.participants.findIndex(
      participant => participant.userId === currentUserId
    );

    if (currentParticipantIndex < 0) {
      return;
    }

    const currentParticipantShareCents =
      split.participants[currentParticipantIndex]?.shareAmountCents ?? 0;
    if (currentParticipantShareCents === 0) {
      return;
    }

    const prev = netByUserId.get(payerId) ?? 0;
    netByUserId.set(
      payerId,
      prev + currentParticipantShareCents * (isCreditTransaction ? 1 : -1)
    );
  });

  settlements.forEach(settlement => {
    const amountCents = settlement.amountCents ?? 0;
    if (amountCents <= 0) {
      return;
    }

    if (settlement.payerUserId === currentUserId) {
      const prev = netByUserId.get(settlement.recipientUserId) ?? 0;
      netByUserId.set(settlement.recipientUserId, prev + amountCents);
      return;
    }

    if (settlement.recipientUserId === currentUserId) {
      const prev = netByUserId.get(settlement.payerUserId) ?? 0;
      netByUserId.set(settlement.payerUserId, prev - amountCents);
    }
  });

  const youOwe: SplitBalanceEntry[] = [];
  const owedToYou: SplitBalanceEntry[] = [];

  netByUserId.forEach((netAmount, userId) => {
    if (netAmount === 0) {
      return;
    }
    if (netAmount > 0) {
      owedToYou.push(buildEntry(userId, netAmount, membersById));
    } else {
      youOwe.push(buildEntry(userId, Math.abs(netAmount), membersById));
    }
  });

  youOwe.sort((first, second) => second.amountCents - first.amountCents);
  owedToYou.sort((first, second) => second.amountCents - first.amountCents);

  const youOweTotalCents = youOwe.reduce(
    (total, entry) => total + entry.amountCents,
    0
  );
  const owedToYouTotalCents = owedToYou.reduce(
    (total, entry) => total + entry.amountCents,
    0
  );

  return {
    youOweTotalCents,
    owedToYouTotalCents,
    youOwe,
    owedToYou,
  };
}
