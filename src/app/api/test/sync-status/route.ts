import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { ConsentStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET() {
  // Verify user is authenticated
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  try {
    // Check overall system status
    const usersWithActiveConsents = await prisma.user.findMany({
      where: {
        consents: {
          some: {
            status: ConsentStatus.AUTHORISED,
          },
        },
      },
      include: {
        consents: {
          where: {
            status: ConsentStatus.AUTHORISED,
          },
          include: {
            userAccountAccesses: {
              include: {
                account: true,
              },
            },
            creditCards: true,
          },
        },
      },
    });

    // Collect all accounts
    const allAccounts = usersWithActiveConsents.flatMap(user =>
      user.consents.flatMap(consent =>
        consent.userAccountAccesses.map(access => ({
          accountId: access.account.accountId,
          userId: user.id,
          userClerkId: user.clerkId,
          consentId: consent.consentId,
          lastTransactionUpdate: access.account.lastTransactionUpdate,
          lastTransactionSync: access.account.lastTransactionSync,
        }))
      )
    );

    const allCreditCards = usersWithActiveConsents.flatMap(user =>
      user.consents.flatMap(consent =>
        consent.creditCards.map(creditCard => ({
          creditCardId: creditCard.creditCardAccountId,
          userId: user.id,
          userClerkId: user.clerkId,
          consentId: consent.consentId,
          lastTransactionUpdate: creditCard.lastTransactionUpdate,
          lastTransactionSync: creditCard.lastTransactionSync,
        }))
      )
    );

    // Check if environment is configured
    const hasEnvConfig = {
      INNGEST_EVENT_KEY: !!process.env.INNGEST_EVENT_KEY,
      INNGEST_SIGNING_KEY: !!process.env.INNGEST_SIGNING_KEY,
    };

    const status = {
      systemReady:
        hasEnvConfig.INNGEST_EVENT_KEY && hasEnvConfig.INNGEST_SIGNING_KEY,
      usersWithActiveConsents: usersWithActiveConsents.length,
      accounts: {
        accounts: allAccounts,
        total: allAccounts.length,
        recentlyUpdated: allAccounts.filter(
          acc =>
            acc.lastTransactionUpdate &&
            Date.now() - acc.lastTransactionUpdate.getTime() <
              24 * 60 * 60 * 1000
        ).length,
      },
      creditCards: {
        accounts: allCreditCards,
        total: allCreditCards.length,
        recentlyUpdated: allCreditCards.filter(
          cc =>
            cc.lastTransactionUpdate &&
            Date.now() - cc.lastTransactionUpdate.getTime() <
              24 * 60 * 60 * 1000
        ).length,
      },
      environment: hasEnvConfig,
      endpoints: {
        inngest: "/api/inngest",
        manualSync: "/api/cron/sync-open-finance-manual",
        statusCheck: "/api/test/sync-status",
      },
      nextScheduledRun: "Daily at 04:00 BRT (07:00 UTC)",
    };

    return NextResponse.json(status);
  } catch (error) {
    console.error("Error checking sync status:", error);
    return NextResponse.json(
      {
        error: "Failed to check sync status",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
