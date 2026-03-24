export type GroupMemberUser = {
  id: string;
  name: string | null;
  email: string | null;
  imageUrl?: string | null;
};

export type GroupMember = {
  id: string;
  userId: string;
  groupId: string;
  role: "OWNER" | "MEMBER";
  status: "INVITED" | "ACTIVE" | "LEFT";
  defaultWeight: number;
  joinedAt: string | Date | null;
  leftAt: string | Date | null;
  user: GroupMemberUser;
};

export type Group = {
  id: string;
  name: string;
  icon: string | null;
  createdByUserId: string;
  createdAt: string | Date;
  members: GroupMember[];
};

export type TransactionSplitParticipant = {
  id: string;
  userId: string;
  shareBps: number;
  shareAmountCents: number;
  user: GroupMemberUser;
};

export type TransactionSplit = {
  id: string;
  groupId: string;
  unifiedTransactionId: string;
  createdByUserId: string;
  createdAt: string | Date;
  voidedAt: string | Date | null;
  group: { id: string; name: string; icon: string | null };
  participants: TransactionSplitParticipant[];
  unifiedTransaction: {
    id: string;
    userId: string;
    transactionName: string;
    amount: number;
    brazilianAmount: number | null;
    currency: string | null;
    transactionDateTime: string | Date;
    creditDebitType: string;
  };
};

export type SplitSettlement = {
  id: string;
  groupId: string;
  unifiedTransactionId: string;
  createdByUserId: string;
  payerUserId: string;
  recipientUserId: string;
  amountCents: number;
  createdAt: string | Date;
  updatedAt: string | Date;
  payer: GroupMemberUser;
  recipient: GroupMemberUser;
  unifiedTransaction: {
    id: string;
    transactionName: string;
    amount: number;
    brazilianAmount: number | null;
    transactionDateTime: string | Date;
  };
};

export type SerializedSplitSettlement = {
  id: string;
  groupId: string;
  unifiedTransactionId: string;
  /** @deprecated prefer direction/counterpartyName in client flows */
  payerUserId: string;
  /** @deprecated prefer direction/counterpartyName in client flows */
  recipientUserId: string;
  direction?: "OUTGOING" | "INCOMING" | "UNKNOWN";
  counterpartyName?: string;
  payerName: string;
  recipientName: string;
  transactionName: string;
  amount: number;
  amountCents: number;
  ignoredAmountCents: number;
  transactionDateTime: string;
  createdAt: string;
};
