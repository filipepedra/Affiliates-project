import { ResourceStatus, ResourceType } from "@prisma/client";
import { syncResourcesInventoryForConsents } from "@/open-finance/sync-steps";

type GetAvailableResourceIdsForConsentInput = {
  consentId: string;
  resourceType: ResourceType;
};

export async function getAvailableResourceIdsForConsent({
  consentId,
  resourceType,
}: GetAvailableResourceIdsForConsentInput) {
  const resourcesSummary = await syncResourcesInventoryForConsents([consentId]);
  const consentResources = resourcesSummary.byConsent.get(consentId) ?? [];
  const resourceIds = consentResources
    .filter(
      resource =>
        resource.type === resourceType &&
        resource.status === ResourceStatus.AVAILABLE
    )
    .map(resource => resource.resourceId);

  return {
    resourceIds,
    hadRefreshFailures: resourcesSummary.hadRefreshFailures,
  };
}
