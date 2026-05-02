import { prisma } from "@/lib/prisma";

type AccountDetailsLike = {
  type?: string | null;
  compeCode?: string | null;
  number?: string | null;
  checkDigit?: string | null;
  branchCode?: string | null;
  subtype?: string | null;
  currency?: string | null;
};

type CreditCardDetailsLike = {
  name?: string | null;
  productType?: string | null;
  productAdditionalInfo?: string | null;
  creditCardNetwork?: string | null;
  networkAdditionalInfo?: string | null;
};

export type CreditCardPaymentMethod = {
  identificationNumber: string;
  isMultipleCreditCard: boolean;
};

type SyncedCreditCardPaymentMethod = {
  id: string;
  identificationNumber: string;
  isMultipleCreditCard: boolean;
};

export function assertCompleteAccountDetails(
  details: AccountDetailsLike | null | undefined,
  resourceId: string
): asserts details is AccountDetailsLike & {
  type: string;
  compeCode: string;
  number: string;
  checkDigit: string;
  branchCode: string;
} {
  if (
    !details?.type ||
    !details.compeCode ||
    !details.number ||
    !details.checkDigit ||
    !details.branchCode
  ) {
    throw new Error(`Incomplete account details for resource ${resourceId}`);
  }
}

export function buildAccountDetailsSyncData(details: AccountDetailsLike) {
  return {
    type: details.type!,
    compeCode: details.compeCode!,
    number: details.number!,
    checkDigit: details.checkDigit!,
    branchCode: details.branchCode!,
    subtype: details.subtype ?? null,
    currency: details.currency ?? "BRL",
  };
}

export function assertCompleteCreditCardDetails(
  details: CreditCardDetailsLike | null | undefined,
  resourceId: string
): asserts details is CreditCardDetailsLike & {
  name: string;
  productType: string;
  creditCardNetwork: string;
} {
  if (!details?.name || !details.productType || !details.creditCardNetwork) {
    throw new Error(
      `Incomplete credit card details for resource ${resourceId}`
    );
  }
}

export function buildCreditCardDetailsSyncData(details: CreditCardDetailsLike) {
  return {
    name: details.name!,
    productType: details.productType!,
    productAdditionalInfo: details.productAdditionalInfo ?? null,
    creditCardNetwork: details.creditCardNetwork!,
    networkAdditionalInfo: details.networkAdditionalInfo ?? null,
  };
}

export async function syncPaymentMethodsForCard(
  creditCardId: string,
  paymentMethods: CreditCardPaymentMethod[]
): Promise<SyncedCreditCardPaymentMethod[]> {
  const syncedPaymentMethods = await Promise.all(
    paymentMethods.map(method =>
      prisma.paymentMethod.upsert({
        where: {
          creditCardId_identificationNumber: {
            creditCardId,
            identificationNumber: method.identificationNumber,
          },
        },
        create: {
          identificationNumber: method.identificationNumber,
          isMultipleCreditCard: method.isMultipleCreditCard,
          creditCardId,
        },
        update: {
          isMultipleCreditCard: method.isMultipleCreditCard,
        },
      })
    )
  );

  await prisma.paymentMethod.deleteMany({
    where: {
      creditCardId,
      identificationNumber: {
        notIn: paymentMethods.map(method => method.identificationNumber),
      },
    },
  });

  return syncedPaymentMethods.map(method => ({
    id: method.id,
    identificationNumber: method.identificationNumber,
    isMultipleCreditCard: method.isMultipleCreditCard,
  }));
}
