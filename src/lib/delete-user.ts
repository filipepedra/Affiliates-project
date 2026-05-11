import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";

export async function deleteUserData(clerkId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { clerkId } });
  if (!user) return;

  const userId = user.id;

  const consents = await prisma.consent.findMany({
    where: { userId },
    select: { consentId: true },
  });

  await Promise.allSettled(
    consents.map(async consent => {
      try {
        await revokeConsent(consent.consentId);
      } catch (err) {
        Sentry.captureException(err, {
          tags: { feature: "account-deletion", stage: "consent_revocation" },
          extra: { consentId: consent.consentId, clerkIdHash: clerkId },
        });
      }
    })
  );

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
