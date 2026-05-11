import { randomUUID, createHash } from "crypto";
import { Webhook } from "svix";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";

function getWebhookSecret(): string {
  const secret = process.env.CLERK_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error("CLERK_WEBHOOK_SECRET is not configured.");
  }
  return secret;
}

function hashForLog(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

type ClerkUserDeletedEvent = {
  type: "user.deleted";
  data: { id: string; deleted: boolean };
};

type ClerkUnknownEvent = { type: string; data: unknown };
type ClerkWebhookEvent = ClerkUserDeletedEvent | ClerkUnknownEvent;

function isUserDeletedEvent(
  event: ClerkWebhookEvent
): event is ClerkUserDeletedEvent {
  return event.type === "user.deleted";
}

export async function deleteUserData(clerkId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { clerkId } });
  if (!user) return;

  const userId = user.id;

  const consents = await prisma.consent.findMany({
    where: { userId },
    select: { consentId: true },
  });

  for (const consent of consents) {
    try {
      await revokeConsent(consent.consentId);
    } catch (err) {
      Sentry.captureException(err, {
        tags: { feature: "account-deletion", stage: "consent_revocation" },
        extra: { consentId: consent.consentId },
      });
    }
  }

  await prisma.$transaction(
    async tx => {
      const ownedGroups = await tx.splitGroup.findMany({
        where: { createdByUserId: userId },
        select: { id: true },
      });
      const ownedGroupIds = ownedGroups.map(g => g.id);

      // 1. SplitSettlement (references SplitGroup + User)
      await tx.splitSettlement.deleteMany({
        where: {
          OR: [
            { createdByUserId: userId },
            { payerUserId: userId },
            { recipientUserId: userId },
            ...(ownedGroupIds.length > 0
              ? [{ groupId: { in: ownedGroupIds } }]
              : []),
          ],
        },
      });

      // 2. TransactionSplitParticipant (references TransactionSplit + User)
      await tx.transactionSplitParticipant.deleteMany({
        where: {
          OR: [
            { userId },
            { transactionSplit: { createdByUserId: userId } },
            ...(ownedGroupIds.length > 0
              ? [
                  {
                    transactionSplit: {
                      groupId: { in: ownedGroupIds },
                    },
                  },
                ]
              : []),
          ],
        },
      });

      // 3. TransactionSplit (references SplitGroup + User)
      await tx.transactionSplit.deleteMany({
        where: {
          OR: [
            { createdByUserId: userId },
            ...(ownedGroupIds.length > 0
              ? [{ groupId: { in: ownedGroupIds } }]
              : []),
          ],
        },
      });

      // 4. SplitBalanceCheckpoint (references SplitGroup)
      if (ownedGroupIds.length > 0) {
        await tx.splitBalanceCheckpoint.deleteMany({
          where: { groupId: { in: ownedGroupIds } },
        });
      }

      // 5. SplitGroupInvitation (references SplitGroup + User + email)
      await tx.splitGroupInvitation.deleteMany({
        where: {
          OR: [
            { invitedByUserId: userId },
            { email: user.email },
            ...(ownedGroupIds.length > 0
              ? [{ groupId: { in: ownedGroupIds } }]
              : []),
          ],
        },
      });

      // 6. SplitGroupMember (references SplitGroup + User)
      await tx.splitGroupMember.deleteMany({
        where: {
          OR: [
            { userId },
            ...(ownedGroupIds.length > 0
              ? [{ groupId: { in: ownedGroupIds } }]
              : []),
          ],
        },
      });

      // 7. SplitGroup
      if (ownedGroupIds.length > 0) {
        await tx.splitGroup.deleteMany({ where: { createdByUserId: userId } });
      }

      // 8. CreditCardTransaction (references User + CreditCard + CreditCardBill)
      await tx.creditCardTransaction.deleteMany({ where: { userId } });

      // 9. PaymentMethod (references CreditCard)
      await tx.paymentMethod.deleteMany({
        where: { creditCard: { userId } },
      });

      // 10. CreditCardBillFinanceCharge (references CreditCardBill)
      await tx.creditCardBillFinanceCharge.deleteMany({
        where: { creditCardBill: { creditCard: { userId } } },
      });

      // 11. CreditCardBillPayment (references CreditCardBill)
      await tx.creditCardBillPayment.deleteMany({
        where: { creditCardBill: { creditCard: { userId } } },
      });

      // 12. CreditCardLimits (references CreditCard)
      await tx.creditCardLimits.deleteMany({
        where: { creditCard: { userId } },
      });

      // 13. CreditCardBill (references CreditCard)
      await tx.creditCardBill.deleteMany({
        where: { creditCard: { userId } },
      });

      // 14. CreditCard
      await tx.creditCard.deleteMany({ where: { userId } });

      // 15. Resource (references Consent)
      await tx.resource.deleteMany({
        where: { consent: { userId } },
      });

      // 16. Consent
      await tx.consent.deleteMany({ where: { userId } });

      // 17. UnifiedTransactions (userId field only, no FK — clean up last)
      await tx.unifiedTransactions.deleteMany({ where: { userId } });

      // 18. User — cascades: ManualTransaction, SyncJob, NotificationRun,
      //     NotificationDelivery, NotificationInteractionReceipt,
      //     NotificationConsentEvent, UserAccountAccess
      await tx.user.delete({ where: { id: userId } });
    },
    { timeout: 30000 }
  );
}

export async function POST(request: Request): Promise<Response> {
  const correlationId = randomUUID();

  try {
    const rawBody = await request.text();
    const svixId = request.headers.get("svix-id");
    const svixTimestamp = request.headers.get("svix-timestamp");
    const svixSignature = request.headers.get("svix-signature");

    console.info("clerk_webhook_received", {
      correlationId,
      hasSvixId: Boolean(svixId),
      hasSvixTimestamp: Boolean(svixTimestamp),
      hasSvixSignature: Boolean(svixSignature),
    });

    if (!svixId || !svixTimestamp || !svixSignature) {
      console.warn("clerk_webhook_missing_svix_headers", { correlationId });
      return NextResponse.json(
        {
          success: false,
          error: "Missing webhook headers.",
          correlationId,
        },
        { status: 400 }
      );
    }

    let secret: string;
    try {
      secret = getWebhookSecret();
    } catch (err) {
      console.warn("clerk_webhook_secret_missing", { correlationId });
      Sentry.captureException(err, {
        tags: {
          feature: "account-deletion",
          stage: "webhook_secret_resolution",
          failure_class: "configuration_missing",
        },
        extra: { correlationId },
      });
      return NextResponse.json(
        {
          success: false,
          error: "Webhook is not configured.",
          correlationId,
        },
        { status: 500 }
      );
    }

    const wh = new Webhook(secret);
    let event: ClerkWebhookEvent;
    try {
      event = wh.verify(rawBody, {
        "svix-id": svixId,
        "svix-timestamp": svixTimestamp,
        "svix-signature": svixSignature,
      }) as ClerkWebhookEvent;
    } catch (err) {
      console.warn("clerk_webhook_signature_invalid", { correlationId });
      Sentry.captureException(err, {
        tags: {
          feature: "account-deletion",
          stage: "webhook_signature_verification",
          failure_class: "signature_verification_failed",
        },
        extra: { correlationId },
      });
      return NextResponse.json(
        {
          success: false,
          error: "Webhook signature verification failed.",
          correlationId,
        },
        { status: 401 }
      );
    }

    if (!isUserDeletedEvent(event)) {
      console.info("clerk_webhook_event_ignored", {
        correlationId,
        type: event.type,
      });
      return NextResponse.json({
        success: true,
        ignored: true,
        correlationId,
      });
    }

    const clerkId = event.data.id;
    if (!clerkId) {
      console.warn("clerk_webhook_user_deleted_missing_id", { correlationId });
      return NextResponse.json(
        {
          success: false,
          error: "Missing user id in event.",
          correlationId,
        },
        { status: 400 }
      );
    }

    console.info("clerk_webhook_user_delete_started", {
      correlationId,
      clerkIdHash: hashForLog(clerkId),
    });

    await deleteUserData(clerkId);

    console.info("clerk_webhook_user_delete_completed", {
      correlationId,
      clerkIdHash: hashForLog(clerkId),
    });

    return NextResponse.json({ success: true, correlationId });
  } catch (error) {
    console.error("clerk_webhook_processing_failed", {
      correlationId,
      error: String(error),
    });
    Sentry.captureException(error, {
      tags: {
        feature: "account-deletion",
        stage: "webhook_processing",
        failure_class: "processing_failed",
      },
      extra: { correlationId },
    });
    return NextResponse.json(
      {
        success: false,
        error: "Webhook processing failed.",
        correlationId,
      },
      { status: 500 }
    );
  }
}
