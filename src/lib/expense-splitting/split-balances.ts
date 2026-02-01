import type {
  GroupMemberUser,
  TransactionSplit,
} from "@/lib/expense-splitting/types";

export type SplitBalanceEntry = {
  userId: string;
  name: string;
  email: string | null;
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
  splits: TransactionSplit[];
  currentUserId: string | null | undefined;
  membersById: Record<string, GroupMemberUser | undefined>;
};

function getSplitTotalCents(split: TransactionSplit) {
  const rawAmount =
    split.unifiedTransaction.brazilianAmount ?? split.unifiedTransaction.amount;
  const normalizedAmount = Number.isFinite(rawAmount) ? rawAmount : 0;
  return Math.round(Math.abs(normalizedAmount) * 100);
}

function buildEntry(
  userId: string,
  amountCents: number,
  membersById: Record<string, GroupMemberUser | undefined>
) {
  const member = membersById[userId];
  return {
    userId,
    name: member?.name || member?.email || "Membro",
    email: member?.email ?? null,
    imageUrl: member?.imageUrl ?? null,
    amountCents,
  };
}

export function buildSplitBalances({
  splits,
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
    if (!payerId || split.participants.length === 0) {
      return;
    }

    const totalCents = getSplitTotalCents(split);
    if (totalCents === 0) {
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
        netByUserId.set(participant.userId, prev + participantShareCents);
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
    netByUserId.set(payerId, prev - currentParticipantShareCents);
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
