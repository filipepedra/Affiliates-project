import { currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeUser } from "@/lib/serializers";
import { getHttpsImageUrlOrNull } from "@/lib/user-image-url";
import { optionalMonthStartDaySchema } from "@/lib/validations/user";
import { isValidCpf } from "@/lib/validations/cpf";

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

    // Validate CPF format (999.999.999-99)
    const cpfRegex = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
    if (!cpfRegex.test(cpf)) {
      return new NextResponse("CPF deve estar no formato 999.999.999-99", {
        status: 400,
      });
    }

    if (!isValidCpf(cpf)) {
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
    const data = {
      email: user.emailAddresses[0].emailAddress,
      name: user.fullName,
      imageUrl,
      imageUrlSyncedAt,
      cpf: cpf,
      ...(validatedMonthStartDay !== undefined && {
        monthStartDay: validatedMonthStartDay,
      }),
    };

    // Use upsert to find or create the user
    const upsertedUser = await prisma.user.upsert({
      where: {
        clerkId: user.id,
      },
      update: data,
      create: {
        ...data,
        clerkId: user.id,
      },
    });

    return NextResponse.json(serializeUser(upsertedUser));
  } catch (error) {
    console.error("[USERS_SETUP]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
