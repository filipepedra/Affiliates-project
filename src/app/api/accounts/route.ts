import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeAccount } from "@/lib/serializers/account";

const syncAccountsSchema = z.object({
  consentId: z.string(),
});

// Sync accounts from the Open Finance API to the database
export async function POST(request: Request) {
  try {
    console.log("🔍 Starting POST /api/accounts");
    const session = await auth();
    if (!session?.userId) {
      console.log("❌ Unauthorized: No session found");
      return new NextResponse("Unauthorized", { status: 401 });
    }
    console.log("✅ Authenticated user:", session.userId);

    const body = await request.json();
    console.log("📦 Request body:", body);
    const result = syncAccountsSchema.safeParse(body);

    if (!result.success) {
      console.log("❌ Validation error:", result.error.flatten().fieldErrors);
      return NextResponse.json(
        {
          message: "Invalid request body",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { consentId } = result.data;
    console.log("✅ Valid consentId:", consentId);

    // Get user from database
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      console.log("❌ User not found in database");
      return new NextResponse("User not found", { status: 404 });
    }
    console.log("✅ Found user in database:", dbUser.id);

    // Fetch accounts from API
    let apiAccounts;
    try {
      console.log("🔄 Fetching accounts from API...");
      apiAccounts = await accountsApi.getAllAccounts(consentId);
      console.log(`✅ Found ${apiAccounts.length} accounts from API`);
    } catch (error) {
      console.error("❌ Error fetching accounts:", error);
      return new NextResponse("Error fetching accounts", { status: 500 });
    }

    // Process each account
    console.log("🔄 Starting account processing...");
    const results = await Promise.all(
      apiAccounts.map(async (apiAccount) => {
        try {
          console.log(`📝 Processing account: ${apiAccount.accountId}`);
          // Get detailed account information and balance concurrently
          const [accountDetails, balance] = await Promise.all([
            accountsApi
              .getAccountById(consentId, apiAccount.accountId)
              .catch((error) => {
                console.error(
                  `❌ Error fetching account details for ID: ${apiAccount.accountId}:`,
                  error,
                );
                return null;
              }),
            accountsApi
              .getBalance(consentId, apiAccount.accountId)
              .catch((error) => {
                console.error(
                  `❌ Error fetching balance for ID: ${apiAccount.accountId}:`,
                  error,
                );
                return null;
              }),
          ]);

          console.log(
            `✅ Fetched details for account ${apiAccount.accountId}:`,
            {
              hasDetails: !!accountDetails,
              hasBalance: !!balance,
            },
          );
          console.log("balance", balance);
          console.log("accountDetails", accountDetails);

          const data = {
            accountId: apiAccount.accountId,
            brandName: apiAccount.brandName,
            companyCnpj: apiAccount.companyCnpj,
            type: apiAccount.type,
            compeCode: apiAccount.compeCode,
            number: apiAccount.number,
            checkDigit: apiAccount.checkDigit,
            branchCode: apiAccount.branchCode,
            // From AccountDetails
            subtype: accountDetails?.subtype ?? null,
            currency: accountDetails?.currency ?? "BRL",
            // From AccountBalance
            availableAmount: parseFloat(
              balance?.availableAmount?.amount ?? "0",
            ),
            availableAmountCurrency:
              balance?.availableAmount?.currency ?? "BRL",
            blockedAmount: parseFloat(balance?.blockedAmount?.amount ?? "0"),
            blockedAmountCurrency: balance?.blockedAmount?.currency ?? "BRL",
            automaticallyInvestedAmount: parseFloat(
              balance?.automaticallyInvestedAmount?.amount ?? "0",
            ),
            automaticallyInvestedAmountCurrency:
              balance?.automaticallyInvestedAmount?.currency ?? "BRL",
            balanceUpdateDateTime: balance?.updateDateTime,
          };

          const result = await prisma.account.upsert({
            where: { accountId: apiAccount.accountId },
            create: {
              userId: dbUser.id,
              consentId: consentId,
              ...data,
            },
            update: data,
            include: {
              consent: {
                select: {
                  organizationLogo: true,
                  organizationName: true,
                },
              },
            },
          });
          console.log(
            `✅ Successfully upserted account: ${apiAccount.accountId}`,
          );
          return serializeAccount(result);
        } catch (error) {
          console.error(
            `❌ Error processing account ${apiAccount.accountId}:`,
            error,
          );
          return null;
        }
      }),
    );

    // Filter out any failed operations
    const successfulResults = results.filter(
      (result): result is NonNullable<typeof result> => result !== null,
    );
    const failedResults = results.filter(
      (result): result is null => result === null,
    );

    console.log("📊 Sync results:", {
      successful: successfulResults.length,
      failed: failedResults.length,
    });

    return NextResponse.json({
      message: "Accounts synced successfully",
      updatedCount: successfulResults.length,
      accounts: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("❌ Error syncing accounts:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

// Get all accounts from the database
export async function GET() {
  try {
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    const accounts = await prisma.account.findMany({
      where: { userId: dbUser.id },
      orderBy: { availableAmount: "desc" },
      include: {
        consent: {
          select: {
            organizationLogo: true,
            organizationName: true,
          },
        },
      },
    });
    return NextResponse.json(accounts.map(serializeAccount));
  } catch (error) {
    console.error("Error fetching accounts:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
