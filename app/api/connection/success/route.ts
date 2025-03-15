import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

// Schema for validating the request body
const connectionSchema = z.object({
  bankId: z.string().min(1),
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
  let data: any;
  try {
    data = await request.json();
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: "Failed to parse JSON data",
        message: "Invalid JSON payload",
      },
      { status: 400 }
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
        { status: 400 }
      );
    }
    throw error; // This should never happen since we're only catching ZodError
  }

  // Process bank connection
  try {
    // TODO: Here you would:
    // 1. Store the connection in your database
    // 2. Initialize data sync with the bank
    // 3. Update user's connected banks list

    return NextResponse.json({
      success: true,
      message: "Bank connection completed successfully",
      data: {
        bankId: validatedData.bankId,
        consentId: validatedData.consentId,
        userId: session.userId,
      },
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
      { status: 500 }
    );
  }
}
