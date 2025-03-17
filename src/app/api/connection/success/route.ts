import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
// Schema for validating the request body
const connectionSchema = z.object({
  consentId: z.string().min(1),
});

type ConnectionData = z.infer<typeof connectionSchema>;

export async function POST(request: Request) {
  // Authentication check
  const session = await auth();
  if (!session.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Parse JSON data
  let data: unknown;
  try {
    data = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: "Failed to parse JSON data",
        message: "Invalid JSON payload",
      },
      { status: 400 },
    );
  }

  // Validate the data
  let validatedData: ConnectionData;
  try {
    validatedData = connectionSchema.parse(data);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid request data",
          details: error.errors,
        },
        { status: 400 },
      );
    }
    throw error; // This should never happen since we're only catching ZodError
  }

  const user = await prisma.user.findUnique({
    where: {
      clerkId: session.userId,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Process bank connection
  try {
    // TODO: Here you would:
    // 1. Store the connection in your database
    // 2. Initialize data sync with the bank
    // 3. Update user's connected banks list

    const consent = await prisma.consent.upsert({
      where: {
        consentId: validatedData.consentId,
        userId: user.id,
      },
      update: {},
      create: {
        consentId: validatedData.consentId,
        userId: user.id,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Bank connection completed successfully",
      data: consent,
    });
  } catch (error) {
    console.error("Error processing bank connection:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to process bank connection",
        message:
          error instanceof Error ? error.message : "Failed to connect to bank",
      },
      { status: 500 },
    );
  }
}
