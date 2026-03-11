import { ConsentStatus, ResourceStatus, ResourceType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { syncResourcesInventoryForConsents } from "@/open-finance/sync-steps";

type GetAvailableResourceIdsForConsentInput = {
  consentId: string;
  resourceType: ResourceType;
};

const RESOURCE_INVENTORY_TTL_MS = 5 * 60 * 1000;

function isFreshSnapshot(lastUpdatedAt: Date | null) {
  if (!lastUpdatedAt) {
    return false;
  }
  return Date.now() - lastUpdatedAt.getTime() <= RESOURCE_INVENTORY_TTL_MS;
}

export async function getAvailableResourceIdsForConsent({
  consentId,
  resourceType,
}: GetAvailableResourceIdsForConsentInput) {
  const consent = await prisma.consent.findUnique({
    where: { consentId },
    select: { status: true },
  });

  if (!consent || consent.status !== ConsentStatus.AUTHORISED) {
    return {
      resourceIds: [],
      hadRefreshFailures: false,
    };
  }

  const persistedResources = await prisma.resource.findMany({
    where: { consentId },
    select: {
      consentId: true,
      resourceId: true,
      type: true,
      status: true,
      updatedAt: true,
    },
  });

  const latestPersistedUpdate =
    persistedResources.length > 0
      ? new Date(
          Math.max(
            ...persistedResources.map(resource => resource.updatedAt.getTime())
          )
        )
      : null;

  const hasPersistedRequestedType = persistedResources.some(
    resource => resource.type === resourceType
  );
  const shouldUsePersistedSnapshot =
    isFreshSnapshot(latestPersistedUpdate) && hasPersistedRequestedType;

  let consentResources: Array<{
    consentId: string;
    resourceId: string;
    type: ResourceType;
    status: ResourceStatus;
  }> = persistedResources;
  let hadRefreshFailures = false;

  if (!shouldUsePersistedSnapshot) {
    const resourcesSummary = await syncResourcesInventoryForConsents([
      consentId,
    ]);
    consentResources =
      resourcesSummary.byConsent.get(consentId) ?? persistedResources;
    hadRefreshFailures = resourcesSummary.hadRefreshFailures;
  }

  const resourceIds = consentResources
    .filter(
      resource =>
        resource.type === resourceType &&
        resource.status === ResourceStatus.AVAILABLE
    )
    .map(resource => resource.resourceId);

  return {
    resourceIds,
    hadRefreshFailures,
  };
}
