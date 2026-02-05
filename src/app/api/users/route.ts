import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeUser } from "@/lib/serializers";
import { getHttpsImageUrlOrNull } from "@/lib/user-image-url";
import { monthStartDaySchema } from "@/lib/validations/user";

export const dynamic = "force-dynamic";

const IMAGE_URL_SYNC_TTL_DAYS = 7;
const SYNC_TTL_MS = IMAGE_URL_SYNC_TTL_DAYS * 24 * 60 * 60 * 1000;

export async function GET() {
  try {
    const { userId } = await auth();

    if (!userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    let user = await prisma.user.findUnique({
      where: {
        clerkId: userId,
      },
    });

    if (!user) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    const shouldSyncImage =
      !user.imageUrlSyncedAt ||
      Date.now() - user.imageUrlSyncedAt.getTime() > SYNC_TTL_MS;

    if (shouldSyncImage) {
      try {
        const clerkUser = await clerkClient.users.getUser(userId);
        const imageUrl = getHttpsImageUrlOrNull(clerkUser.imageUrl);

        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            imageUrl,
            imageUrlSyncedAt: new Date(),
          },
        });
      } catch (error) {
        console.error(
          "[USERS_GET_IMAGE_SYNC] Failed to sync imageUrl from Clerk",
          {
            userId: user.id,
            error: error instanceof Error ? error.message : String(error),
          }
        );
      }
    }

    return NextResponse.json(serializeUser(user));
  } catch (error) {
    console.error("[USERS_GET]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { userId } = await auth();

    if (!userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    const body = await request.json();
    const { monthStartDay } = body;

    const validationResult = monthStartDaySchema.safeParse(monthStartDay);
    if (!validationResult.success) {
      return new NextResponse(
        validationResult.error.errors[0]?.message ||
          "monthStartDay must be a number between 1 and 28",
        { status: 400 }
      );
    }

    const validatedMonthStartDay = validationResult.data;

    const user = await prisma.user.update({
      where: {
        clerkId: userId,
      },
      data: {
        monthStartDay: validatedMonthStartDay,
      },
    });

    return NextResponse.json(serializeUser(user));
  } catch (error) {
    console.error("[USERS_PATCH]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
