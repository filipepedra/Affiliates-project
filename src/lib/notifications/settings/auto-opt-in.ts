import {
  NotificationChannel,
  NotificationConsentEventType,
  NotificationContactSource,
} from "@prisma/client";
import type { PrismaClient } from "@prisma/client";

export type ApplyWeeklyDigestAutoOptInResult =
  | { applied: true }
  | { applied: false; reason: "prior_opt_out" | "already_opted_in" };

export async function applyWeeklyDigestAutoOptIn(params: {
  userId: string;
  phoneSource: NotificationContactSource;
  prismaClient: PrismaClient;
}): Promise<ApplyWeeklyDigestAutoOptInResult> {
  const { userId, phoneSource, prismaClient } = params;

  return prismaClient.$transaction(async tx => {
    // Serialize all consent writes for this user so a concurrent OPT_OUT
    // from the settings PATCH cannot be lost between our count() and INSERT.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

    const priorOptOutCount = await tx.notificationConsentEvent.count({
      where: {
        userId,
        channel: NotificationChannel.WHATSAPP,
        eventType: NotificationConsentEventType.OPT_OUT,
      },
    });

    if (priorOptOutCount > 0) {
      return { applied: false, reason: "prior_opt_out" as const };
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { whatsappOptIn: true },
    });

    if (user?.whatsappOptIn) {
      return { applied: false, reason: "already_opted_in" as const };
    }

    const now = new Date();

    await tx.user.update({
      where: { id: userId },
      data: { whatsappOptIn: true, whatsappOptInAt: now },
    });

    await tx.notificationConsentEvent.create({
      data: {
        userId,
        channel: NotificationChannel.WHATSAPP,
        eventType: NotificationConsentEventType.OPT_IN,
        source: phoneSource,
        occurredAt: now,
      },
    });

    return { applied: true };
  });
}
