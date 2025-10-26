import { ConsentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  serializeCreditCard,
  SerializedCreditCard,
} from "@/lib/serializers/credit-card";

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

  return creditCards.map(serializeCreditCard);
}
