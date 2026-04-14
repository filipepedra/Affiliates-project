export type SplitTransferPlanEntry = {
  payerUserId: string;
  payerName: string;
  payerImageUrl: string | null;
  recipientUserId: string;
  recipientName: string;
  recipientImageUrl: string | null;
  amountCents: number;
};

export type SplitTransferPlanEdge = {
  payerUserId: string;
  recipientUserId: string;
  amountCents: number;
};

export type SplitBalances = {
  transfers: SplitTransferPlanEntry[];
  currentUserPayableTransfers: SplitTransferPlanEntry[];
  currentUserBalanceView: {
    youOweTotalCents: number;
    owedToYouTotalCents: number;
    youOwe: SplitTransferPlanEntry[];
    owedToYou: SplitTransferPlanEntry[];
    isSettledForCurrentUser: boolean;
  };
};

export type MemberNetPosition = {
  userId: string;
  amountCents: number;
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

type ComputeMemberNetPositionsArgs = Omit<
  BuildSplitBalancesArgs,
  "currentUserId" | "membersById"
>;

function compareByAmountDescThenUserIdAsc(
  first: MemberNetPosition,
  second: MemberNetPosition
) {
  const amountDifference = second.amountCents - first.amountCents;
  if (amountDifference !== 0) {
    return amountDifference;
  }

  return first.userId.localeCompare(second.userId);
}

function getMemberDisplay(
  userId: string,
  membersById: BuildSplitBalancesArgs["membersById"]
) {
  const member = membersById[userId];

  return {
    name: member?.name || member?.email || "Membro",
    imageUrl: member?.imageUrl ?? null,
  };
}

function buildCurrentUserBalanceView({
  transfers,
  currentUserId,
}: {
  transfers: SplitTransferPlanEntry[];
  currentUserId: string;
}) {
  const youOwe = transfers.filter(
    transfer => transfer.payerUserId === currentUserId
  );
  const owedToYou = transfers.filter(
    transfer => transfer.recipientUserId === currentUserId
  );

  return {
    youOweTotalCents: youOwe.reduce(
      (total, transfer) => total + transfer.amountCents,
      0
    ),
    owedToYouTotalCents: owedToYou.reduce(
      (total, transfer) => total + transfer.amountCents,
      0
    ),
    youOwe,
    owedToYou,
    isSettledForCurrentUser: youOwe.length === 0 && owedToYou.length === 0,
  };
}

export function computeMemberNetPositions({
  splits,
  settlements = [],
}: ComputeMemberNetPositionsArgs): MemberNetPosition[] {
  const netByUserId = new Map<string, number>();

  const addNet = (userId: string, deltaAmountCents: number) => {
    if (!userId || deltaAmountCents === 0) {
      return;
    }

    const nextAmount = (netByUserId.get(userId) ?? 0) + deltaAmountCents;
    if (nextAmount === 0) {
      netByUserId.delete(userId);
      return;
    }

    netByUserId.set(userId, nextAmount);
  };

  splits.forEach(split => {
    const payerUserId = split.unifiedTransaction.userId;
    const isCreditTransaction =
      split.unifiedTransaction.creditDebitType === "CREDITO";

    split.participants.forEach(participant => {
      const shareAmountCents = participant.shareAmountCents ?? 0;
      if (shareAmountCents <= 0 || participant.userId === payerUserId) {
        return;
      }

      if (isCreditTransaction) {
        addNet(payerUserId, -shareAmountCents);
        addNet(participant.userId, shareAmountCents);
        return;
      }

      addNet(payerUserId, shareAmountCents);
      addNet(participant.userId, -shareAmountCents);
    });
  });

  settlements.forEach(settlement => {
    const amountCents = settlement.amountCents ?? 0;
    if (
      amountCents <= 0 ||
      settlement.payerUserId === settlement.recipientUserId
    ) {
      return;
    }

    addNet(settlement.payerUserId, amountCents);
    addNet(settlement.recipientUserId, -amountCents);
  });

  return Array.from(netByUserId.entries())
    .map(([userId, amountCents]) => ({
      userId,
      amountCents,
    }))
    .filter(position => position.amountCents !== 0);
}

export function buildTransferPlan({
  netPositions,
  membersById,
}: {
  netPositions: MemberNetPosition[];
  membersById: BuildSplitBalancesArgs["membersById"];
}): SplitTransferPlanEntry[] {
  const transferEdges = buildTransferPlanEdges({
    netPositions,
  });

  return transferEdges.map(transfer => {
    const payerDisplay = getMemberDisplay(transfer.payerUserId, membersById);
    const recipientDisplay = getMemberDisplay(
      transfer.recipientUserId,
      membersById
    );

    return {
      payerUserId: transfer.payerUserId,
      payerName: payerDisplay.name,
      payerImageUrl: payerDisplay.imageUrl,
      recipientUserId: transfer.recipientUserId,
      recipientName: recipientDisplay.name,
      recipientImageUrl: recipientDisplay.imageUrl,
      amountCents: transfer.amountCents,
    };
  });
}

export function buildTransferPlanEdges({
  netPositions,
}: {
  netPositions: MemberNetPosition[];
}): SplitTransferPlanEdge[] {
  const debtors = netPositions
    .filter(position => position.amountCents < 0)
    .map(position => ({
      userId: position.userId,
      amountCents: Math.abs(position.amountCents),
    }))
    .sort(compareByAmountDescThenUserIdAsc);

  const creditors = netPositions
    .filter(position => position.amountCents > 0)
    .map(position => ({
      userId: position.userId,
      amountCents: position.amountCents,
    }))
    .sort(compareByAmountDescThenUserIdAsc);

  const transfers: SplitTransferPlanEdge[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;

  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];

    if (!debtor || !creditor) {
      break;
    }

    const amountCents = Math.min(debtor.amountCents, creditor.amountCents);
    if (amountCents <= 0) {
      break;
    }

    transfers.push({
      payerUserId: debtor.userId,
      recipientUserId: creditor.userId,
      amountCents,
    });

    debtor.amountCents -= amountCents;
    creditor.amountCents -= amountCents;

    if (debtor.amountCents === 0) {
      debtorIndex += 1;
    }

    if (creditor.amountCents === 0) {
      creditorIndex += 1;
    }
  }

  return transfers;
}

export function buildSplitBalances({
  splits,
  settlements = [],
  currentUserId,
  membersById,
}: BuildSplitBalancesArgs): SplitBalances {
  if (!currentUserId) {
    return {
      transfers: [],
      currentUserPayableTransfers: [],
      currentUserBalanceView: {
        youOweTotalCents: 0,
        owedToYouTotalCents: 0,
        youOwe: [],
        owedToYou: [],
        isSettledForCurrentUser: true,
      },
    };
  }

  const netPositions = computeMemberNetPositions({
    splits,
    settlements,
  });
  const transfers = buildTransferPlan({
    netPositions,
    membersById,
  });

  return {
    transfers,
    currentUserPayableTransfers: transfers.filter(
      transfer => transfer.payerUserId === currentUserId
    ),
    currentUserBalanceView: buildCurrentUserBalanceView({
      transfers,
      currentUserId,
    }),
  };
}
