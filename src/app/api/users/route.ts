import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeUser } from "@/lib/serializers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = await auth();

    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    let user = await prisma.user.findUnique({
      where: {
        clerkId: userId,
      },
    });

    // If user doesn't exist in database, create automatically
    if (!user) {
      const clerkUser = await currentUser();
      if (!clerkUser) {
        return new NextResponse("Clerk user not found", { status: 404 });
      }

      user = await prisma.user.create({
        data: {
          clerkId: userId,
          email: clerkUser.emailAddresses[0].emailAddress,
          name: clerkUser.fullName,
          cpf: `temp_${userId}`, // Temporary CPF to force redirection to /welcome
        },
      });
    }

    return NextResponse.json(serializeUser(user));
  } catch (error) {
    console.error("[USERS_GET]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
