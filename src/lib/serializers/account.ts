import { z } from "zod";
import { getBankNameDetails } from "../bank-helper";

export const AccountSchema = z
  .object({
    id: z.string(),
    accountId: z.string(),
    consentId: z.string(),
    brandName: z.string(),
    type: z.string(),
    compeCode: z.string(),
    availableAmount: z.number(),
    blockedAmount: z.number(),
    automaticallyInvestedAmount: z.number(),
    availableAmountCurrency: z.string(),
    balanceUpdateDateTime: z.date().nullable(),
    branchCode: z.string(),
    number: z.string(),
    checkDigit: z.string(),
    consent: z.object({
      organizationName: z.string().nullable(),
      organizationLogo: z.string().nullable(),
    }),
  })
  .transform((account) => ({
    id: account.id,
    consentId: account.consentId,
    accountId: account.accountId,
    brandName: account.brandName,
    type: account.type,
    bankName: getBankNameDetails(
      account.brandName,
      account.compeCode,
      account.consent.organizationName || undefined,
    ),
    balance: {
      available: account.availableAmount,
      blocked: account.blockedAmount,
      automaticallyInvested: account.automaticallyInvestedAmount,
      currency: account.availableAmountCurrency,
      updatedAt: account.balanceUpdateDateTime,
    },
    branch: {
      code: account.branchCode,
      number: account.number,
      checkDigit: account.checkDigit,
    },
    organization: {
      name: account.consent.organizationName,
      logo: account.consent.organizationLogo,
    },
  }));

export type SerializedAccount = z.infer<typeof AccountSchema>;

export const serializeAccount = (
  account: z.input<typeof AccountSchema>,
): SerializedAccount => {
  return AccountSchema.parse(account);
};
