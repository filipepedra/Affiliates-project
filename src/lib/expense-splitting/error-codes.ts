export const EXPENSE_SPLIT_ERROR_CODES = {
  splitExists: "SPLIT_EXISTS",
  transactionNotFound: "TRANSACTION_NOT_FOUND",
  groupNotFound: "GROUP_NOT_FOUND",
  forbidden: "FORBIDDEN",
  rateLimit: "RATE_LIMIT",
  ineligibleTransaction: "INELIGIBLE_TRANSACTION",
  insufficientMembers: "GROUP_INSUFFICIENT_MEMBERS",
  invalidParticipants: "INVALID_PARTICIPANTS",
  invalidShareBps: "INVALID_SHARE_BPS",
  splitNotFound: "SPLIT_NOT_FOUND",
  settlementExists: "SETTLEMENT_EXISTS",
  settlementInvalid: "INVALID_SETTLEMENT",
  settlementNotFound: "SETTLEMENT_NOT_FOUND",
} as const;

export type ExpenseSplitErrorCode =
  (typeof EXPENSE_SPLIT_ERROR_CODES)[keyof typeof EXPENSE_SPLIT_ERROR_CODES];
