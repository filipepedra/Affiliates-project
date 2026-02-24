import { prisma } from "@/lib/prisma";
import { ResourceStatus, type Prisma } from "@prisma/client";

type PrismaDbClient = typeof prisma | Prisma.TransactionClient;

/**
 * Soft-deactivates all active resources for a consent.
 * Idempotent: already unavailable resources are skipped.
 */
export async function markConsentResourcesUnavailable(
  consentId: string,
  db: PrismaDbClient = prisma
) {
  const { count } = await db.resource.updateMany({
    where: {
      consentId,
      status: { not: ResourceStatus.UNAVAILABLE },
    },
    data: { status: ResourceStatus.UNAVAILABLE },
  });

  return count;
}
