import * as Sentry from "@sentry/nextjs";
import { ConsentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  serializeCreditCard,
  SerializedCreditCard,
} from "@/lib/serializers/credit-card";
import {
  CREDIT_CARD_SUMMARY_SENTRY_TAGS,
  getCreditCardSummary,
} from "@/lib/serializers/credit-card-summary";

export async function getSerializedCreditCardsForUser(
  userId: string
): Promise<SerializedCreditCard[]> {
  const creditCards = await prisma.creditCard.findMany({
    where: {
      userId,
      consent: { status: ConsentStatus.AUTHORISED },
    },
    orderBy: { createdAt: "desc" },
    include: {
      consent: {
        select: {
          organizationLogo: true,
          organizationName: true,
        },
      },
      paymentMethod: true,
      bills: true,
      limits: true,
    },
  });

  let cardsWithMultipleLimitGroups = 0;
  const serializedCreditCards = creditCards.map(creditCard => {
    const summary = getCreditCardSummary(creditCard);

    if (summary.logicalLimitGroupCount > 1) {
      cardsWithMultipleLimitGroups += 1;
    }

    return serializeCreditCard(creditCard, summary);
  });

  if (cardsWithMultipleLimitGroups > 0) {
    Sentry.captureMessage(
      "Credit card summary normalization retained multiple logical limit groups",
      {
        level: "info",
        tags: {
          ...CREDIT_CARD_SUMMARY_SENTRY_TAGS,
          calculation: "limit-group-count",
        },
        extra: {
          cardsWithMultipleLimitGroups,
          totalCreditCards: creditCards.length,
        },
      }
    );
  }

  return serializedCreditCards;
}
