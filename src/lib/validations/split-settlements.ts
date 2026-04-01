import { z } from "zod";

const nonEmptyString = z.string().trim().min(1).max(128);

export const createSplitSettlementSchema = z.object({
  groupId: nonEmptyString,
  unifiedTransactionId: nonEmptyString,
  recipientUserId: nonEmptyString,
});
