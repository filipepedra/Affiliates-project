import { currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { serializeUser } from "@/lib/serializers";
import { getHttpsImageUrlOrNull } from "@/lib/user-image-url";
import { optionalMonthStartDaySchema } from "@/lib/validations/user";
import { isValidCpf, normalizeCpf } from "@/lib/validations/cpf";
import { deleteUserData } from "@/lib/delete-user";

export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    const body = await request.json();
    const { cpf, monthStartDay } = body;

    if (!cpf) {
      return new NextResponse("CPF é obrigatório", { status: 400 });
    }

    const normalizedCpf = normalizeCpf(cpf);
    if (normalizedCpf.length !== 11) {
      return new NextResponse("CPF deve conter 11 dígitos", {
        status: 400,
      });
    }

    if (!isValidCpf(normalizedCpf)) {
      console.warn("[USERS_SETUP] Invalid CPF check digits", {
        clerkId: user.id,
        route: "/api/users/setup",
      });
      return new NextResponse("CPF inválido", { status: 400 });
    }

    // Validate monthStartDay if provided
    let validatedMonthStartDay: number | undefined = undefined;
    if (monthStartDay !== undefined) {
      const validationResult =
        optionalMonthStartDaySchema.safeParse(monthStartDay);
      if (!validationResult.success) {
        return new NextResponse(
          validationResult.error.errors[0]?.message ||
            "monthStartDay must be a number between 1 and 28",
          { status: 400 }
        );
      }
      validatedMonthStartDay = validationResult.data;
    }

    const imageUrl = getHttpsImageUrlOrNull(user.imageUrl);
    const imageUrlSyncedAt = imageUrl ? new Date() : null;
    const email = user.emailAddresses[0].emailAddress;
    const data = {
      email,
      name: user.fullName,
      imageUrl,
      imageUrlSyncedAt,
      cpf: normalizedCpf,
      ...(validatedMonthStartDay !== undefined && {
        monthStartDay: validatedMonthStartDay,
      }),
    };

    const upsertArgs = {
      where: { clerkId: user.id },
      update: data,
      create: { ...data, clerkId: user.id },
    };

    let upsertedUser;
    try {
      upsertedUser = await prisma.user.upsert(upsertArgs);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        // Webhook may have failed previously — orphaned user with same email or CPF.
        // Query by the conflicting field (email OR cpf) and verify both match
        // before destroying, to avoid wiping the wrong account.
        const orphan = await prisma.user.findFirst({
          where: { OR: [{ email }, { cpf: normalizedCpf }] },
        });
        if (orphan && orphan.email === email && orphan.cpf === normalizedCpf) {
          console.warn("[USERS_SETUP] Orphaned user found, cleaning up", {
            clerkId: user.id,
            orphanClerkId: orphan.clerkId,
          });
          await deleteUserData(orphan.clerkId);
          upsertedUser = await prisma.user.upsert(upsertArgs);
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    }

    return NextResponse.json(serializeUser(upsertedUser));
  } catch (error) {
    console.error("[USERS_SETUP]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
