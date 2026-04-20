import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { AccessLevel } from "@prisma/client";

export interface AdminContext {
  id: string;
}

export interface TargetUser {
  id: string;
  monthStartDay: number | null;
}

export async function requireAdmin() {
  try {
    const session = await auth();
    if (!session?.userId) {
      return {
        error: new NextResponse("Não autorizado", { status: 401 }),
      } as const;
    }

    const adminUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
      select: { id: true, accessLevel: true },
    });

    if (!adminUser) {
      return {
        error: new NextResponse("Usuário não encontrado", { status: 404 }),
      } as const;
    }

    if (adminUser.accessLevel !== AccessLevel.ADMIN) {
      return {
        error: new NextResponse("Forbidden: Admin access required", {
          status: 403,
        }),
      } as const;
    }

    return { admin: { id: adminUser.id } } as const;
  } catch (error) {
    console.error("Error verifying admin session", error);
    return {
      error: new NextResponse("Erro de autenticação", { status: 401 }),
    } as const;
  }
}

export async function resolveTargetUser(searchParams: URLSearchParams) {
  const userId = searchParams.get("userId");
  const email = searchParams.get("email");

  if (!userId && !email) {
    return {
      error: NextResponse.json(
        {
          success: false,
          error: "Parâmetro 'userId' ou 'email' é obrigatório",
        },
        { status: 400 }
      ),
    } as const;
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        ...(userId ? [{ id: userId }] : []),
        ...(email
          ? [
              {
                email: {
                  equals: email,
                  mode: Prisma.QueryMode.insensitive,
                },
              },
            ]
          : []),
      ],
    },
    select: { id: true, monthStartDay: true },
  });

  if (!user) {
    return {
      error: NextResponse.json(
        {
          success: false,
          error: "Usuário alvo não encontrado",
        },
        { status: 404 }
      ),
    } as const;
  }

  return { user } as const;
}
