import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
} from "@prisma/client";
import { WEEKLY_DIGEST_NOTIFICATION_KIND } from "./notification-preferences";

type AutoOptInTransactionClient = {
  user: {
    update(args: {
      where: { id: string };
      data: {
        phone?: string | null;
        phoneSource?: NotificationContactSource | null;
        whatsappOptIn: boolean;
        whatsappOptInAt: Date;
      };
    }): Promise<unknown>;
  };
  notificationPreference: {
    upsert(args: {
      where: {
        userId_notificationKind: {
          userId: string;
          notificationKind: string;
        };
      };
      create: {
        userId: string;
        notificationKind: string;
        enabled: boolean;
      };
      update: {
        enabled: boolean;
      };
    }): Promise<unknown>;
  };
  notificationConsentEvent: {
    count(args: {
      where: {
        userId: string;
        channel: NotificationChannel;
        eventType: NotificationConsentEventType;
      };
    }): Promise<number>;
    create(args: {
      data: {
        userId: string;
        channel: NotificationChannel;
        eventType: NotificationConsentEventType;
        source: NotificationContactSource;
        occurredAt: Date;
      };
    }): Promise<unknown>;
  };
};

export type WeeklyDigestAutoOptInSource =
  | typeof NotificationContactSource.USER_INPUT
  | typeof NotificationContactSource.CLERK;

export type ApplyWeeklyDigestAutoOptInResult =
  | {
      applied: true;
      occurredAt: Date;
    }
  | {
      applied: false;
      reason:
        | "already_opted_in"
        | "missing_valid_phone"
        | "intentional_opt_out";
    };

export async function hasIntentionalWhatsAppOptOut(params: {
  tx: Pick<AutoOptInTransactionClient, "notificationConsentEvent">;
  userId: string;
}): Promise<boolean> {
  const optOutCount = await params.tx.notificationConsentEvent.count({
    where: {
      userId: params.userId,
      channel: NotificationChannel.WHATSAPP,
      eventType: NotificationConsentEventType.OPT_OUT,
    },
  });

  return optOutCount > 0;
}

export async function applyWeeklyDigestAutoOptIn(params: {
  tx: AutoOptInTransactionClient;
  userId: string;
  phoneE164: string | null;
  source: WeeklyDigestAutoOptInSource;
  isAlreadyOptedIn: boolean;
  persistPhone?: boolean;
  now?: Date;
}): Promise<ApplyWeeklyDigestAutoOptInResult> {
  if (!params.phoneE164) {
    return {
      applied: false,
      reason: "missing_valid_phone",
    };
  }

  if (params.isAlreadyOptedIn) {
    return {
      applied: false,
      reason: "already_opted_in",
    };
  }

  if (
    await hasIntentionalWhatsAppOptOut({
      tx: params.tx,
      userId: params.userId,
    })
  ) {
    return {
      applied: false,
      reason: "intentional_opt_out",
    };
  }

  const occurredAt = params.now ?? new Date();

  await params.tx.notificationPreference.upsert({
    where: {
      userId_notificationKind: {
        userId: params.userId,
        notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
      },
    },
    create: {
      userId: params.userId,
      notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
      enabled: true,
    },
    update: {
      enabled: true,
    },
  });

  await params.tx.user.update({
    where: {
      id: params.userId,
    },
    data: {
      ...(params.persistPhone
        ? {
            phone: params.phoneE164,
            phoneSource: params.source,
          }
        : {}),
      whatsappOptIn: true,
      whatsappOptInAt: occurredAt,
    },
  });

  await params.tx.notificationConsentEvent.create({
    data: {
      userId: params.userId,
      channel: NotificationChannel.WHATSAPP,
      eventType: NotificationConsentEventType.OPT_IN,
      source: params.source,
      occurredAt,
    },
  });

  return {
    applied: true,
    occurredAt,
  };
}
