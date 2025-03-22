import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeAccount } from "@/lib/serializers/account";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Update account balance from Open Finance API
export async function POST(
  request: Request,
  context: { params: { accountId: string } },
) {
  try {
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const { accountId } = context.params;

    // Get user from database and verify account belongs to user
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId, accounts: { some: { accountId } } },
      include: { accounts: true },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    // Can assume account exists because of previous check
    const account = dbUser.accounts.find(
      (account) => account.accountId === accountId,
    )!;

    if (!account.consentId) {
      return new NextResponse("Account has no associated consent", {
        status: 400,
      });
    }

    // Fetch balance from API
    let balance;
    try {
      balance = await accountsApi.getBalance(account.consentId, accountId);
    } catch (error) {
      console.error(`Error fetching balance for account ${accountId}:`, error);
      return new NextResponse("Error fetching balance", { status: 500 });
    }

    // Update account balance
    const updatedAccount = await prisma.account.update({
      where: { accountId },
      data: {
        availableAmount: parseFloat(balance?.availableAmount?.amount || "0"),
        availableAmountCurrency: balance?.availableAmount?.currency,
        blockedAmount: parseFloat(balance?.blockedAmount?.amount || "0"),
        blockedAmountCurrency: balance?.blockedAmount?.currency,
        automaticallyInvestedAmount: parseFloat(
          balance?.automaticallyInvestedAmount?.amount || "0",
        ),
        automaticallyInvestedAmountCurrency:
          balance?.automaticallyInvestedAmount?.currency,
        balanceUpdateDateTime: balance?.updateDateTime,
      },
      include: {
        consent: {
          select: {
            organizationLogo: true,
            organizationName: true,
          },
        },
      },
    });

    return NextResponse.json({
      message: "Balance updated successfully",
      account: serializeAccount(updatedAccount),
    });
  } catch (error) {
    console.error("Error updating balance:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
