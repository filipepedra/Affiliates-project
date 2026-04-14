import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
  Prisma,
} from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildNotificationSettingsSnapshot,
  type NotificationSettingsSnapshot,
  resolveUserPhone,
  validateNotificationSettingsUpdate,
} from "@/lib/notifications";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { serializeNotificationSettings } from "@/lib/serializers";
import {
  normalizeNullablePhoneInput,
  updateNotificationSettingsSchema,
} from "@/lib/validations/notifications";

export const dynamic = "force-dynamic";

const UNAUTHORIZED_MESSAGE = "Nao autorizado";
const USER_NOT_FOUND_MESSAGE = "Usuario nao encontrado";
const INVALID_REQUEST_MESSAGE = "Dados invalidos.";

function getPersistedFallbackPhone(user: {
  phone: string | null;
  phoneSource: NotificationContactSource | null;
}) {
  return user.phoneSource === NotificationContactSource.USER_INPUT
    ? user.phone
    : null;
}

async function materializeDetectedClerkPhone(params: {
  user: {
    id: string;
    phone: string | null;
    phoneSource: NotificationContactSource | null;
  };
  snapshot: NotificationSettingsSnapshot;
}) {
  if (
    params.user.phoneSource === NotificationContactSource.USER_INPUT ||
    !params.snapshot.detectedPhoneE164
  ) {
    return params.user;
  }

  const shouldPersistPhone =
    params.user.phone !== params.snapshot.detectedPhoneE164 ||
    params.user.phoneSource !== NotificationContactSource.CLERK;

  if (!shouldPersistPhone) {
    return params.user;
  }

  return prisma.user.update({
    where: {
      id: params.user.id,
    },
    data: {
      phone: params.snapshot.detectedPhoneE164,
      phoneSource: NotificationContactSource.CLERK,
    },
    select: {
      id: true,
      phone: true,
      phoneSource: true,
    },
  });
}

export async function GET() {
  let clerkId: string | null = null;
  let internalUserId: string | null = null;

  try {
    const authResult = await auth();
    clerkId = authResult.userId;

    if (!clerkId) {
      return new NextResponse(UNAUTHORIZED_MESSAGE, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: {
        clerkId,
      },
    });

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
    }

    internalUserId = user.id;

    const snapshot = await buildNotificationSettingsSnapshot(user, {
      clerkPhoneSource,
    });
    await materializeDetectedClerkPhone({
      user,
      snapshot,
    });

    return NextResponse.json(serializeNotificationSettings(snapshot));
  } catch (error) {
    console.error("[NOTIFICATION_SETTINGS_GET]", {
      clerkId,
      internalUserId,
      error: error instanceof Error ? error.message : String(error),
    });

    return new NextResponse("Internal Error", { status: 500 });
  }
}

export async function PATCH(request: Request) {
  let clerkId: string | null = null;
  let internalUserId: string | null = null;

  try {
    const authResult = await auth();
    clerkId = authResult.userId;

    if (!clerkId) {
      return new NextResponse(UNAUTHORIZED_MESSAGE, { status: 401 });
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return new NextResponse(INVALID_REQUEST_MESSAGE, { status: 400 });
    }

    const validationResult = updateNotificationSettingsSchema.safeParse(body);

    if (!validationResult.success) {
      return new NextResponse(
        validationResult.error.errors[0]?.message ?? INVALID_REQUEST_MESSAGE,
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: {
        clerkId,
      },
    });

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
    }

    internalUserId = user.id;

    const clerkCandidates = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: user.clerkId,
    });
    const cachedClerkPhoneSource = {
      getPhoneCandidates: async () => clerkCandidates,
    };

    const fallbackPhone = normalizeNullablePhoneInput(
      validationResult.data.fallbackPhone
    );

    const requestedWhatsappOptIn =
      validationResult.data.whatsappOptIn ?? user.whatsappOptIn;
    const targetWhatsappOptIn = fallbackPhone ? true : requestedWhatsappOptIn;

    const nextState = await validateNotificationSettingsUpdate(
      {
        user,
        fallbackPhone,
        whatsappOptIn: targetWhatsappOptIn,
      },
      {
        clerkPhoneSource: cachedClerkPhoneSource,
      }
    );

    if (!nextState.success) {
      return new NextResponse(nextState.errorMessage, { status: 400 });
    }

    const currentResolution = await resolveUserPhone(
      {
        userId: user.id,
        clerkUserId: user.clerkId,
        fallbackUserPhone: getPersistedFallbackPhone(user),
        whatsappOptIn: user.whatsappOptIn,
      },
      {
        clerkPhoneSource: cachedClerkPhoneSource,
      }
    );

    const now = new Date();
    const optInChanged = user.whatsappOptIn !== targetWhatsappOptIn;

    const updatedUser = await prisma.$transaction(async tx => {
      const savedUser = await tx.user.update({
        where: {
          id: user.id,
        },
        data: {
          phone: nextState.normalizedFallbackPhone,
          phoneSource: nextState.normalizedFallbackPhone
            ? NotificationContactSource.USER_INPUT
            : null,
          whatsappOptIn: targetWhatsappOptIn,
          ...(targetWhatsappOptIn
            ? optInChanged
              ? { whatsappOptInAt: now }
              : {}
            : { whatsappOptInAt: null }),
        },
      });

      if (
        optInChanged &&
        (targetWhatsappOptIn ||
          currentResolution.source === "clerk" ||
          currentResolution.source === "user_input")
      ) {
        await tx.notificationConsentEvent.create({
          data: {
            userId: user.id,
            channel: NotificationChannel.WHATSAPP,
            eventType: targetWhatsappOptIn
              ? NotificationConsentEventType.OPT_IN
              : NotificationConsentEventType.OPT_OUT,
            source: targetWhatsappOptIn
              ? (nextState.nextEffectivePhoneSource ??
                NotificationContactSource.USER_INPUT)
              : currentResolution.source === "clerk"
                ? NotificationContactSource.CLERK
                : NotificationContactSource.USER_INPUT,
            occurredAt: now,
          },
        });
      }

      return savedUser;
    });

    const snapshot = await buildNotificationSettingsSnapshot(updatedUser, {
      clerkPhoneSource: cachedClerkPhoneSource,
    });

    return NextResponse.json(serializeNotificationSettings(snapshot));
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return new NextResponse(INVALID_REQUEST_MESSAGE, { status: 400 });
    }

    console.error("[NOTIFICATION_SETTINGS_PATCH]", {
      clerkId,
      internalUserId,
      error: error instanceof Error ? error.message : String(error),
    });

    return new NextResponse("Internal Error", { status: 500 });
  }
}
