import { ConsentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  serializeCreditCard,
  SerializedCreditCard,
} from "@/lib/serializers/credit-card";
import { countCreditCardsWithMultipleLogicalLimitGroups } from "@/lib/serializers/credit-card-summary";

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

  const cardsWithMultipleLimitGroups =
    countCreditCardsWithMultipleLogicalLimitGroups(creditCards);

  if (cardsWithMultipleLimitGroups > 0) {
    console.info(
      "Credit card summary normalization retained multiple logical limit groups",
      {
        cardsWithMultipleLimitGroups,
        totalCreditCards: creditCards.length,
      }
    );
  }

  return creditCards.map(serializeCreditCard);
}
