import { z } from "zod";
import { getBankNameDetails, ITAU_COMPE_CODE } from "../bank-helper";

export const AccountSchema = z
  .object({
    id: z.string(),
    accountId: z.string(),
    consentId: z.string(),
    brandName: z.string().nullable(),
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
    lastTransactionUpdate: z.date().nullable(),
    lastTransactionSync: z.date().nullable(),
  })
  .transform(account => {
    const resolvedBrandName =
      account.brandName ?? account.consent.organizationName ?? "Banco";

    return {
      // accountId is the external ID
      id: account.accountId,
      consentId: account.consentId,
      brandName: resolvedBrandName,
      type: account.type,
      bankName: getBankNameDetails(
        resolvedBrandName,
        account.compeCode,
        account.consent.organizationName || undefined
      ),
      balance: {
        available: account.availableAmount,
        blocked: account.blockedAmount,
        automaticallyInvested: account.automaticallyInvestedAmount,
        // Only Itaú (341) is known to report Fundo Automático as exclusive from availableAmount;
        // for other banks we conservatively use availableAmount alone to avoid double-counting overlapping fields.
        total:
          account.compeCode === ITAU_COMPE_CODE
            ? Number(
                (
                  account.availableAmount + account.automaticallyInvestedAmount
                ).toFixed(2)
              )
            : account.availableAmount,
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
      lastTransactionUpdate: account.lastTransactionUpdate,
      lastTransactionSync: account.lastTransactionSync,
    };
  });

export type SerializedAccount = z.infer<typeof AccountSchema>;

export const serializeAccount = (
  account: z.input<typeof AccountSchema>
): SerializedAccount => {
  return AccountSchema.parse(account);
};
