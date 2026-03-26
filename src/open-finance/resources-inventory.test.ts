jest.mock("@/lib/prisma", () => ({
  prisma: {
    consent: {
      findUnique: jest.fn(),
    },
    resource: {
      findMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/sync-steps", () => ({
  syncResourcesInventoryForConsents: jest.fn(),
}));
const { syncResourcesInventoryForConsents } = jest.requireMock(
  "@/open-finance/sync-steps"
);

import { ResourceStatus, ResourceType } from "@prisma/client";
import { getAvailableResourceIdsForConsent } from "./resources-inventory";

describe("getAvailableResourceIdsForConsent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.consent.findUnique.mockResolvedValue({
      status: "AUTHORISED",
    });
  });

  it("returns empty resources for non-authorised consent without refresh", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce({
      status: "REJECTED",
    });

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(result.resourceIds).toEqual([]);
    expect(result.hadRefreshFailures).toBe(false);
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
    expect(syncResourcesInventoryForConsents).not.toHaveBeenCalled();
  });

  it("returns empty resources when consent does not exist", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce(null);

    const result = await getAvailableResourceIdsForConsent({
      consentId: "nonexistent",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(result.resourceIds).toEqual([]);
    expect(result.hadRefreshFailures).toBe(false);
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
    expect(syncResourcesInventoryForConsents).not.toHaveBeenCalled();
  });

  it("filters resources by requested type and AVAILABLE status", async () => {
    prisma.resource.findMany.mockResolvedValue([]);
    syncResourcesInventoryForConsents.mockResolvedValue({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "acc-1",
              type: ResourceType.ACCOUNT,
              status: ResourceStatus.AVAILABLE,
            },
            {
              consentId: "consent-1",
              resourceId: "acc-2",
              type: ResourceType.ACCOUNT,
              status: ResourceStatus.UNAVAILABLE,
            },
            {
              consentId: "consent-1",
              resourceId: "card-1",
              type: ResourceType.CREDIT_CARD_ACCOUNT,
              status: ResourceStatus.AVAILABLE,
            },
          ],
        ],
      ]),
      hadRefreshFailures: false,
    });

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(result.resourceIds).toEqual(["acc-1"]);
    expect(result.hadRefreshFailures).toBe(false);
  });

  it("returns empty resources when consent key is missing in refreshed map", async () => {
    prisma.resource.findMany.mockResolvedValue([]);
    syncResourcesInventoryForConsents.mockResolvedValue({
      byConsent: new Map([["another-consent", []]]),
      hadRefreshFailures: false,
    });

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(result.resourceIds).toEqual([]);
    expect(result.hadRefreshFailures).toBe(false);
  });

  it("propagates refresh failures while still returning available resources", async () => {
    prisma.resource.findMany.mockResolvedValue([]);
    syncResourcesInventoryForConsents.mockResolvedValue({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "acc-1",
              type: ResourceType.ACCOUNT,
              status: ResourceStatus.AVAILABLE,
            },
          ],
        ],
      ]),
      hadRefreshFailures: true,
    });

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(result.resourceIds).toEqual(["acc-1"]);
    expect(result.hadRefreshFailures).toBe(true);
  });

  it("uses persisted fresh snapshot and skips refresh call", async () => {
    prisma.resource.findMany.mockResolvedValue([
      {
        consentId: "consent-1",
        resourceId: "acc-1",
        type: ResourceType.ACCOUNT,
        status: ResourceStatus.AVAILABLE,
        updatedAt: new Date(),
      },
    ]);

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(syncResourcesInventoryForConsents).not.toHaveBeenCalled();
    expect(result.resourceIds).toEqual(["acc-1"]);
    expect(result.hadRefreshFailures).toBe(false);
  });

  it("refreshes inventory when persisted snapshot is stale", async () => {
    prisma.resource.findMany.mockResolvedValue([
      {
        consentId: "consent-1",
        resourceId: "acc-stale",
        type: ResourceType.ACCOUNT,
        status: ResourceStatus.AVAILABLE,
        updatedAt: new Date(Date.now() - 6 * 60 * 1000),
      },
    ]);
    syncResourcesInventoryForConsents.mockResolvedValue({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "acc-fresh",
              type: ResourceType.ACCOUNT,
              status: ResourceStatus.AVAILABLE,
            },
          ],
        ],
      ]),
      hadRefreshFailures: false,
    });

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.ACCOUNT,
    });

    expect(syncResourcesInventoryForConsents).toHaveBeenCalledWith([
      "consent-1",
    ]);
    expect(result.resourceIds).toEqual(["acc-fresh"]);
  });

  it("refreshes inventory when the cached snapshot is fresh but missing the requested type", async () => {
    prisma.resource.findMany.mockResolvedValue([
      {
        consentId: "consent-1",
        resourceId: "acc-1",
        type: ResourceType.ACCOUNT,
        status: ResourceStatus.AVAILABLE,
        updatedAt: new Date(),
      },
    ]);
    syncResourcesInventoryForConsents.mockResolvedValue({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "loan-1",
              type: ResourceType.LOAN,
              status: ResourceStatus.AVAILABLE,
            },
          ],
        ],
      ]),
      hadRefreshFailures: false,
    });

    const result = await getAvailableResourceIdsForConsent({
      consentId: "consent-1",
      resourceType: ResourceType.LOAN,
    });

    expect(syncResourcesInventoryForConsents).toHaveBeenCalledWith([
      "consent-1",
    ]);
    expect(result.resourceIds).toEqual(["loan-1"]);
    expect(result.hadRefreshFailures).toBe(false);
  });
});
