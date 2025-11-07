import { currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeUser } from "@/lib/serializers";

export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const body = await request.json();
    const { cpf, monthStartDay } = body;

    if (!cpf) {
      return new NextResponse("CPF is required", { status: 400 });
    }

    // Validate CPF format (999.999.999-99)
    const cpfRegex = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
    if (!cpfRegex.test(cpf)) {
      return new NextResponse("CPF must be in format 999.999.999-99", {
        status: 400,
      });
    }

    // Validate monthStartDay if provided
    if (monthStartDay !== undefined) {
      if (
        typeof monthStartDay !== "number" ||
        monthStartDay < 1 ||
        monthStartDay > 28
      ) {
        return new NextResponse(
          "monthStartDay must be a number between 1 and 28",
          { status: 400 }
        );
      }
    }

    const data = {
      email: user.emailAddresses[0].emailAddress,
      name: user.fullName,
      cpf: cpf,
      ...(monthStartDay !== undefined && { monthStartDay }),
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
