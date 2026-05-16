import {
  buildAvailableResourceKeySet,
  syncAccountDetailsForUser,
  syncAccountTransactions,
  syncConsentsForUser,
  syncCreditCardDetailsForUser,
  syncResourcesInventoryForConsents,
  syncCreditCardBills,
  reconcileCreditCardBillTransactions,
  syncCreditCardLimits,
  syncCreditCardTransactions,
} from "./sync-steps";
import { ConsentStatus, ResourceStatus, ResourceType } from "@prisma/client";
import type { CreditCardTransaction as CreditCardApiTransaction } from "@/open-finance/api";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
    account: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    userAccountAccess: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    resource: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
    },
    paymentMethod: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    transaction: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    creditCard: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    creditCardTransaction: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
    },
    creditCardBill: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    creditCardLimits: {
      upsert: jest.fn(),
    },
    consent: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
  },
}));

jest.mock("@/open-finance/api", () => ({
  getConsentList: jest.fn(),
  getAvailableResources: jest.fn(),
  accountsApi: {
    getAccountById: jest.fn(),
    getTransactionsCurrent: jest.fn(),
    getAllTransactions: jest.fn(),
  },
  creditCardsApi: {
    getCreditCardById: jest.fn(),
    getBills: jest.fn(),
    getLimits: jest.fn(),
    getCurrentTransactions: jest.fn(),
    getBillTransactions: jest.fn(),
    getAllTransactions: jest.fn(),
  },
}));

jest.mock("@/open-finance/helper", () => ({
  ...jest.requireActual("@/open-finance/helper"),
  logOpenFinanceError: jest.fn(),
}));
jest.mock("@/lib/serializers", () => ({
  serializeConsent: jest.fn(consent => consent),
}));
jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

const { prisma } = jest.requireMock("@/lib/prisma");
const { accountsApi, creditCardsApi, getAvailableResources, getConsentList } =
  jest.requireMock("@/open-finance/api");
const Sentry = jest.requireMock("@sentry/nextjs");

beforeEach(() => {
  prisma.$transaction.mockImplementation(
    async (
      operations:
        | Array<Promise<unknown>>
        | ((tx: typeof prisma) => Promise<unknown> | unknown)
    ) => {
      if (typeof operations === "function") {
        return operations(prisma);
      }
      return Promise.all(operations);
    }
  );
  prisma.resource.findMany.mockResolvedValue([]);
  prisma.resource.upsert.mockResolvedValue({});
  prisma.resource.updateMany.mockResolvedValue({ count: 0 });
  prisma.account.findMany.mockResolvedValue([]);
  prisma.userAccountAccess.findMany.mockResolvedValue([]);
  prisma.userAccountAccess.createMany.mockResolvedValue({ count: 0 });
  prisma.userAccountAccess.findUnique.mockResolvedValue(null);
  prisma.userAccountAccess.create.mockImplementation(
    ({ data }: { data: unknown }) =>
      Promise.resolve({
        ...(data as Record<string, unknown>),
        consent: {
          consentId: "consent-1",
          statusUpdateDateTime: new Date("2025-01-01T00:00:00Z"),
          organizationName: "Banco",
          organizationLogo: null,
        },
      })
  );
  prisma.userAccountAccess.update.mockImplementation(
    ({ data }: { data: unknown }) =>
      Promise.resolve({
        ...(data as Record<string, unknown>),
        consentId: (data as { consentId: string }).consentId,
        consent: {
          consentId: (data as { consentId: string }).consentId,
          statusUpdateDateTime: new Date("2025-01-02T00:00:00Z"),
          organizationName: "Banco",
          organizationLogo: null,
        },
      })
  );
  prisma.userAccountAccess.updateMany.mockResolvedValue({ count: 1 });
  prisma.paymentMethod.upsert.mockResolvedValue({});
  prisma.paymentMethod.deleteMany.mockResolvedValue({ count: 0 });
  prisma.creditCardLimits.upsert.mockResolvedValue({});
  prisma.consent.update.mockResolvedValue({});
  prisma.creditCard.findMany.mockResolvedValue([]);
  prisma.creditCardTransaction.findUnique.mockResolvedValue(null);
  prisma.creditCardTransaction.create.mockResolvedValue({});
  prisma.creditCardTransaction.update.mockResolvedValue({});
});

describe("sync-steps consent updates", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("preserves stored expirationDateTime when API omits the field", async () => {
    const existingExpiration = new Date("2025-03-20T00:00:00Z");
    getConsentList.mockResolvedValue([
      {
        id: "consent-1",
        consentId: "urn:consent-1",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-08-20T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-1",
        clientId: "client-1",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    prisma.consent.findUnique.mockResolvedValueOnce({
      status: "AUTHORISED",
      statusUpdateDateTime: new Date("2025-08-19T00:00:00Z"),
      expirationDateTime: existingExpiration,
    });
    prisma.consent.upsert.mockResolvedValueOnce({
      id: "db-1",
      userId: "user-1",
      consentId: "consent-1",
      consentIdUrn: "urn:consent-1",
      status: "AUTHORISED",
      statusUpdateDateTime: new Date("2025-08-20T00:00:00Z"),
      permissions: ["ACCOUNTS_READ"],
      creationDateTime: new Date("2024-03-20T00:00:00Z"),
      expirationDateTime: existingExpiration,
      loggedUserDocumentId: "12345678900",
      loggedUserRel: "CPF",
      kind: "CONSENT",
      brandId: "brand-1",
      clientId: "client-1",
      organizationName: "Org",
      organizationLogo: "logo",
      consentTerm: 1,
      consentTermUnit: "YEAR",
    });

    await syncConsentsForUser("12345678900", "user-1");

    expect(prisma.consent.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.not.objectContaining({
          expirationDateTime: expect.anything(),
        }),
      })
    );
  });

  it("includes authorised consent older than 2025-07-15", async () => {
    getConsentList.mockResolvedValue([
      {
        id: "consent-old-authorised",
        consentId: "urn:consent-old-authorised",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-04-10T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-1",
        clientId: "client-1",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    prisma.consent.findUnique.mockResolvedValueOnce(null);
    prisma.consent.upsert.mockResolvedValueOnce({
      id: "db-old-authorised",
      userId: "user-1",
      consentId: "consent-old-authorised",
      consentIdUrn: "urn:consent-old-authorised",
      status: "AUTHORISED",
      statusUpdateDateTime: new Date("2025-04-10T00:00:00Z"),
      permissions: ["ACCOUNTS_READ"],
      creationDateTime: new Date("2024-03-20T00:00:00Z"),
      expirationDateTime: null,
      loggedUserDocumentId: "12345678900",
      loggedUserRel: "CPF",
      kind: "CONSENT",
      brandId: "brand-1",
      clientId: "client-1",
      organizationName: "Org",
      organizationLogo: "logo",
      consentTerm: 1,
      consentTermUnit: "YEAR",
    });

    const result = await syncConsentsForUser("12345678900", "user-1");

    expect(prisma.consent.upsert).toHaveBeenCalledTimes(1);
    expect(result.synced).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.consents).toHaveLength(1);
    expect(result.consents[0]?.consentId).toBe("consent-old-authorised");
  });

  it("skips consents without statusUpdateDateTime and emits observability warning", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    getConsentList.mockResolvedValue([
      {
        id: "consent-missing-status-1",
        consentId: "urn:consent-missing-status-1",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-1",
        clientId: "client-1",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
      {
        id: "consent-missing-status-2",
        consentId: "urn:consent-missing-status-2",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "REJECTED",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-2",
        clientId: "client-2",
        organizationName: "Org 2",
        organizationLogo: "logo-2",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    const result = await syncConsentsForUser("12345678900", "user-1");

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(2);
    expect(result.consents).toEqual([]);
    expect(prisma.consent.upsert).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "CONSENTS_SKIPPED_WITHOUT_STATUS_UPDATE_DATETIME",
      expect.objectContaining({
        userId: "user-1",
        totalConsentsFromApi: 2,
        skippedCount: 2,
      })
    );
    warnSpy.mockRestore();
  });

  it("continues syncing other consents when one consent processing fails", async () => {
    getConsentList.mockResolvedValue([
      {
        id: "consent-ok",
        consentId: "urn:consent-ok",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-04-10T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-ok",
        clientId: "client-ok",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
      {
        id: "consent-fails",
        consentId: "urn:consent-fails",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-04-10T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-fails",
        clientId: "client-fails",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    prisma.consent.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    prisma.consent.upsert
      .mockResolvedValueOnce({
        id: "db-ok",
        userId: "user-1",
        consentId: "consent-ok",
        consentIdUrn: "urn:consent-ok",
        status: "AUTHORISED",
        statusUpdateDateTime: new Date("2025-04-10T00:00:00Z"),
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: new Date("2024-03-20T00:00:00Z"),
        expirationDateTime: null,
        loggedUserDocumentId: "12345678900",
        loggedUserRel: "CPF",
        kind: "CONSENT",
        brandId: "brand-ok",
        clientId: "client-ok",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      })
      .mockRejectedValueOnce(new Error("db transient failure"));

    const result = await syncConsentsForUser("12345678900", "user-1");

    expect(prisma.consent.upsert).toHaveBeenCalledTimes(2);
    expect(result.synced).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.consents).toHaveLength(1);
    expect(result.consents[0]?.consentId).toBe("consent-ok");
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it("fails the consent sync when every processable consent processing fails", async () => {
    getConsentList.mockResolvedValue([
      {
        id: "consent-fails-1",
        consentId: "urn:consent-fails-1",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-04-10T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-fails-1",
        clientId: "client-fails-1",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
      {
        id: "consent-fails-2",
        consentId: "urn:consent-fails-2",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-04-10T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-fails-2",
        clientId: "client-fails-2",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    prisma.consent.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    prisma.consent.upsert
      .mockRejectedValueOnce(new Error("db transient failure 1"))
      .mockRejectedValueOnce(new Error("db transient failure 2"));

    await expect(syncConsentsForUser("12345678900", "user-1")).rejects.toThrow(
      "db transient failure 2"
    );

    expect(prisma.consent.upsert).toHaveBeenCalledTimes(2);
    expect(Sentry.captureException).toHaveBeenCalledTimes(2);
  });

  it("invalidates resources when consent sync marks consent as non-authorised", async () => {
    getConsentList.mockResolvedValue([
      {
        id: "consent-2",
        consentId: "urn:consent-2",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "REJECTED",
        statusUpdateDateTime: "2025-08-20T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-1",
        clientId: "client-1",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    prisma.consent.findUnique.mockResolvedValueOnce(null);
    prisma.consent.upsert.mockResolvedValueOnce({
      id: "db-2",
      userId: "user-1",
      consentId: "consent-2",
      consentIdUrn: "urn:consent-2",
      status: ConsentStatus.REJECTED,
      statusUpdateDateTime: new Date("2025-08-20T00:00:00Z"),
      permissions: ["ACCOUNTS_READ"],
      creationDateTime: new Date("2024-03-20T00:00:00Z"),
      expirationDateTime: null,
      loggedUserDocumentId: "12345678900",
      loggedUserRel: "CPF",
      kind: "CONSENT",
      brandId: "brand-1",
      clientId: "client-1",
      organizationName: "Org",
      organizationLogo: "logo",
      consentTerm: 1,
      consentTermUnit: "YEAR",
    });

    await syncConsentsForUser("12345678900", "user-1");

    expect(prisma.resource.updateMany).toHaveBeenCalledWith({
      where: {
        consentId: "consent-2",
        status: { not: ResourceStatus.UNAVAILABLE },
      },
      data: { status: ResourceStatus.UNAVAILABLE },
    });
  });

  it("invalidates resources when unhealthy consent is forced to rejected", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-unhealthy",
        brandId: "consent-unhealthy",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockRejectedValueOnce(new Error("401 expired"));

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-unhealthy",
          brandId: "consent-unhealthy",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(1);
    expect(prisma.consent.update).toHaveBeenCalledWith({
      where: { consentId: "consent-unhealthy" },
      data: expect.objectContaining({
        status: ConsentStatus.REJECTED,
      }),
    });
    expect(prisma.resource.updateMany).toHaveBeenCalledWith({
      where: {
        consentId: "consent-unhealthy",
        status: { not: ResourceStatus.UNAVAILABLE },
      },
      data: { status: ResourceStatus.UNAVAILABLE },
    });
  });

  it("invalidates a repeated unhealthy consent only once per account-details run", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-unhealthy",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-unhealthy",
        brandId: "consent-unhealthy",
        resourceId: "acc-2",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockRejectedValue(new Error("401 expired"));

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-unhealthy",
          brandId: "consent-unhealthy",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(2);
    expect(prisma.consent.update).toHaveBeenCalledTimes(1);
    expect(prisma.resource.updateMany).toHaveBeenCalledTimes(1);
  });

  it("skips in-flight account upserts in the same batch once consent gets rejected", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-unhealthy",
        resourceId: "acc-fails",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-unhealthy",
        resourceId: "acc-late",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockImplementation(
      async (_consentId: string, resourceId: string) => {
        if (resourceId === "acc-fails") {
          throw new Error("401 expired");
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        return {
          type: "CONTA",
          compeCode: "001",
          number: "123",
          checkDigit: "0",
          branchCode: "0001",
          subtype: "CONTA_DEPOSITO_A_VISTA",
          currency: "BRL",
        };
      }
    );

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-unhealthy",
          brandId: "consent-unhealthy",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.failed).toBe(1);
    expect(result.rejectedConsentIds).toEqual(["consent-unhealthy"]);
    expect(prisma.account.upsert).not.toHaveBeenCalled();
    expect(prisma.consent.update).toHaveBeenCalledTimes(1);
  });

  it("still detects unhealthy plain-string errors when deciding consent rejection", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-string-error",
        brandId: "consent-string-error",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockRejectedValueOnce(
      "unauthorized token expired"
    );

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-string-error",
          brandId: "consent-string-error",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(1);
    expect(prisma.consent.update).toHaveBeenCalledWith({
      where: { consentId: "consent-string-error" },
      data: expect.objectContaining({
        status: ConsentStatus.REJECTED,
      }),
    });
  });

  it("does not reject a consent for generic non-auth expired messages", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-non-auth-expired",
        brandId: "consent-non-auth-expired",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockRejectedValueOnce(
      "request expired after timeout"
    );

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-non-auth-expired",
          brandId: "consent-non-auth-expired",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(1);
    expect(prisma.consent.update).not.toHaveBeenCalled();
  });

  it("syncs resource inventory and marks missing resources as unavailable", async () => {
    getAvailableResources.mockResolvedValueOnce({
      data: [{ resourceId: "acc-1", type: "ACCOUNT", status: "AVAILABLE" }],
    });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 1 });

    const result = await syncResourcesInventoryForConsents(["consent-new"]);

    expect(getAvailableResources).toHaveBeenCalledWith("consent-new");
    expect(prisma.resource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          consentId_resourceId: {
            consentId: "consent-new",
            resourceId: "acc-1",
          },
        },
      })
    );
    expect(prisma.resource.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          consentId: "consent-new",
          resourceId: { notIn: ["acc-1"] },
        }),
        data: { status: "UNAVAILABLE" },
      })
    );
    expect(result.resourcesSynced).toBe(1);
    expect(result.resourcesAvailableAccounts).toBe(1);
    expect(result.resourcesUnavailable).toBe(1);
    expect(result.hadRefreshFailures).toBe(false);
    expect(result.refreshFailedConsentIds).toEqual([]);
    expect(result.reauthorizationRequiredConsentIds).toEqual([]);
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
  });

  it("forces consent rejection for refresh-token reauthorization failures in resources stage", async () => {
    getAvailableResources.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        data: { code: "FALHA_FLUXO_REFRESH_TOKEN" },
      },
    });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 2 });

    const result = await syncResourcesInventoryForConsents([
      "consent-reauth-required",
    ]);

    expect(result.hadRefreshFailures).toBe(true);
    expect(result.refreshFailedConsentIds).toEqual(["consent-reauth-required"]);
    expect(result.reauthorizationRequiredConsentIds).toEqual([
      "consent-reauth-required",
    ]);
    expect(result.resourcesSynced).toBe(0);
    expect(result.byConsent.get("consent-reauth-required")).toEqual([]);
    expect(prisma.consent.update).toHaveBeenCalledWith({
      where: { consentId: "consent-reauth-required" },
      data: expect.objectContaining({
        status: ConsentStatus.REJECTED,
      }),
    });
    expect(prisma.resource.updateMany).toHaveBeenCalledWith({
      where: {
        consentId: "consent-reauth-required",
        status: { not: ResourceStatus.UNAVAILABLE },
      },
      data: { status: ResourceStatus.UNAVAILABLE },
    });
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
  });

  it("rejects only the failed consent when batch has one reauthorization-required and one healthy", async () => {
    getAvailableResources
      .mockResolvedValueOnce({
        data: [{ resourceId: "acc-ok", type: "ACCOUNT", status: "AVAILABLE" }],
      })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          data: {
            errors: [
              { code: "GENERIC_PROVIDER_FAILURE" },
              { code: "FALHA_FLUXO_REFRESH_TOKEN" },
            ],
          },
        },
      });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 1 });

    const result = await syncResourcesInventoryForConsents([
      "consent-ok",
      "consent-broken",
    ]);

    expect(result.hadRefreshFailures).toBe(true);
    expect(result.refreshFailedConsentIds).toEqual(["consent-broken"]);
    expect(result.reauthorizationRequiredConsentIds).toEqual([
      "consent-broken",
    ]);
    expect(result.byConsent.get("consent-ok")).toEqual([
      {
        consentId: "consent-ok",
        resourceId: "acc-ok",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    expect(result.byConsent.get("consent-broken")).toEqual([]);
    expect(prisma.consent.update).toHaveBeenCalledWith({
      where: { consentId: "consent-broken" },
      data: expect.objectContaining({ status: ConsentStatus.REJECTED }),
    });
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
  });

  it("rejects 401 resource refresh failures even without provider reauthorization code", async () => {
    getAvailableResources.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 401,
        data: { code: "GENERIC_PROVIDER_FAILURE" },
      },
    });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 1 });

    const result = await syncResourcesInventoryForConsents(["consent-401"]);

    expect(result.hadRefreshFailures).toBe(true);
    expect(result.refreshFailedConsentIds).toEqual(["consent-401"]);
    expect(result.reauthorizationRequiredConsentIds).toEqual(["consent-401"]);
    expect(result.byConsent.get("consent-401")).toEqual([]);
    expect(prisma.consent.update).toHaveBeenCalledWith({
      where: { consentId: "consent-401" },
      data: expect.objectContaining({ status: ConsentStatus.REJECTED }),
    });
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
  });

  it("keeps fallback-to-persisted snapshot for non-refresh-token resource failures", async () => {
    getAvailableResources.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        data: { code: "GENERIC_PROVIDER_FAILURE" },
      },
    });
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-failed",
        resourceId: "acc-fallback",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);

    const result = await syncResourcesInventoryForConsents(["consent-failed"]);

    expect(result.hadRefreshFailures).toBe(true);
    expect(result.refreshFailedConsentIds).toEqual(["consent-failed"]);
    expect(result.reauthorizationRequiredConsentIds).toEqual([]);
    expect(result.byConsent.get("consent-failed")).toEqual([
      {
        consentId: "consent-failed",
        resourceId: "acc-fallback",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    expect(prisma.resource.findMany).toHaveBeenCalledTimes(1);
  });

  it("falls back to persisted snapshot when terminal resource rejection cannot be persisted atomically", async () => {
    getAvailableResources.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        data: { code: "FALHA_FLUXO_REFRESH_TOKEN" },
      },
    });
    prisma.consent.update.mockRejectedValueOnce(
      new Error("transaction failed")
    );
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-reauth-fallback",
        resourceId: "acc-fallback",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);

    const result = await syncResourcesInventoryForConsents([
      "consent-reauth-fallback",
    ]);

    expect(result.hadRefreshFailures).toBe(true);
    expect(result.refreshFailedConsentIds).toEqual(["consent-reauth-fallback"]);
    expect(result.reauthorizationRequiredConsentIds).toEqual([]);
    expect(result.byConsent.get("consent-reauth-fallback")).toEqual([
      {
        consentId: "consent-reauth-fallback",
        resourceId: "acc-fallback",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    expect(prisma.resource.findMany).toHaveBeenCalledTimes(1);
  });

  it("supports raw array responses from getAvailableResources", async () => {
    getAvailableResources.mockResolvedValueOnce([
      { resourceId: "acc-raw", type: "ACCOUNT", status: "AVAILABLE" },
    ]);
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await syncResourcesInventoryForConsents(["consent-raw"]);

    expect(result.resourcesSynced).toBe(1);
    expect(result.resourcesAvailableAccounts).toBe(1);
    expect(result.resourcesUnavailable).toBe(0);
    expect(result.byConsent.get("consent-raw")).toEqual([
      {
        consentId: "consent-raw",
        resourceId: "acc-raw",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
  });

  it("persists newly supported resource types without failing the whole snapshot", async () => {
    getAvailableResources.mockResolvedValueOnce({
      data: [
        { resourceId: "acc-1", type: "ACCOUNT", status: "AVAILABLE" },
        {
          resourceId: "loan-1",
          type: "LOAN",
          status: "UNAVAILABLE",
        },
        {
          resourceId: "fund-1",
          type: "FUND",
          status: "UNAVAILABLE",
        },
      ],
    });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await syncResourcesInventoryForConsents(["consent-mixed"]);

    expect(prisma.resource.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        create: expect.objectContaining({
          consentId: "consent-mixed",
          resourceId: "loan-1",
          type: "LOAN",
          status: "UNAVAILABLE",
        }),
        update: expect.objectContaining({
          type: "LOAN",
          status: "UNAVAILABLE",
        }),
      })
    );
    expect(prisma.resource.upsert).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        create: expect.objectContaining({
          consentId: "consent-mixed",
          resourceId: "fund-1",
          type: "FUND",
          status: "UNAVAILABLE",
        }),
        update: expect.objectContaining({
          type: "FUND",
          status: "UNAVAILABLE",
        }),
      })
    );
    expect(result.hadRefreshFailures).toBe(false);
    expect(result.resourcesSynced).toBe(3);
    expect(result.resourcesAvailableAccounts).toBe(1);
    expect(result.resourcesAvailableCards).toBe(0);
    expect(result.resourcesUnavailable).toBe(2);
    expect(result.byConsent.get("consent-mixed")).toEqual([
      {
        consentId: "consent-mixed",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-mixed",
        resourceId: "loan-1",
        type: "LOAN",
        status: "UNAVAILABLE",
      },
      {
        consentId: "consent-mixed",
        resourceId: "fund-1",
        type: "FUND",
        status: "UNAVAILABLE",
      },
    ]);
  });

  it("persists supported non-account resource snapshots", async () => {
    getAvailableResources.mockResolvedValueOnce({
      data: [
        {
          resourceId: "financing-1",
          type: "FINANCING",
          status: "AVAILABLE",
        },
        {
          resourceId: "invoice-financing-1",
          type: "INVOICE_FINANCING",
          status: "UNAVAILABLE",
        },
        {
          resourceId: "treasure-title-1",
          type: "TREASURE_TITLE",
          status: "UNAVAILABLE",
        },
      ],
    });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await syncResourcesInventoryForConsents([
      "consent-new-types-only",
    ]);

    expect(result.hadRefreshFailures).toBe(false);
    expect(result.resourcesSynced).toBe(3);
    expect(result.resourcesAvailableAccounts).toBe(0);
    expect(result.resourcesAvailableCards).toBe(0);
    expect(result.resourcesUnavailable).toBe(2);
    expect(result.byConsent.get("consent-new-types-only")).toEqual([
      {
        consentId: "consent-new-types-only",
        resourceId: "financing-1",
        type: "FINANCING",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-new-types-only",
        resourceId: "invoice-financing-1",
        type: "INVOICE_FINANCING",
        status: "UNAVAILABLE",
      },
      {
        consentId: "consent-new-types-only",
        resourceId: "treasure-title-1",
        type: "TREASURE_TITLE",
        status: "UNAVAILABLE",
      },
    ]);
  });

  it("skips unknown resource types without failing the whole snapshot", async () => {
    getAvailableResources.mockResolvedValueOnce({
      data: [
        { resourceId: "acc-1", type: "ACCOUNT", status: "AVAILABLE" },
        {
          resourceId: "future-1",
          type: "FUTURE_RESOURCE" as never,
          status: "UNAVAILABLE",
        },
      ],
    });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await syncResourcesInventoryForConsents([
      "consent-unknown-type",
    ]);

    expect(prisma.resource.upsert).toHaveBeenCalledTimes(1);
    expect(result.hadRefreshFailures).toBe(false);
    expect(result.resourcesSynced).toBe(1);
    expect(result.resourcesAvailableAccounts).toBe(1);
    expect(result.resourcesAvailableCards).toBe(0);
    expect(result.resourcesUnavailable).toBe(0);
    expect(result.byConsent.get("consent-unknown-type")).toEqual([
      {
        consentId: "consent-unknown-type",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
  });

  it("treats unknown API envelope as empty snapshot and marks persisted resources unavailable", async () => {
    getAvailableResources.mockResolvedValueOnce({ payload: [] });
    prisma.resource.updateMany.mockResolvedValueOnce({ count: 2 });

    const result = await syncResourcesInventoryForConsents(["consent-empty"]);

    expect(result.resourcesSynced).toBe(0);
    expect(result.resourcesAvailableAccounts).toBe(0);
    expect(result.resourcesAvailableCards).toBe(0);
    expect(result.resourcesUnavailable).toBe(2);
    expect(result.byConsent.get("consent-empty")).toEqual([]);
    expect(prisma.resource.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { consentId: "consent-empty" },
      })
    );
  });

  it("counts incomplete account details as failed and skips upsert", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.accounts).toEqual([]);
    expect(prisma.account.upsert).not.toHaveBeenCalled();
  });

  it("syncs account details from available ACCOUNT resources only", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-new",
        resourceId: "acc-old",
        type: "ACCOUNT",
        status: "UNAVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockResolvedValue({
      id: "acc-1",
      accountId: "acc-1",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    });

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(accountsApi.getAccountById).toHaveBeenCalledTimes(1);
    expect(accountsApi.getAccountById).toHaveBeenCalledWith(
      "consent-new",
      "acc-1"
    );
    expect(prisma.account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          brandName: null,
          companyCnpj: null,
          detailsSyncedAt: expect.any(Date),
        }),
        update: expect.objectContaining({
          detailsSyncedAt: expect.any(Date),
        }),
      })
    );
    expect(result.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: "acc-1",
          consentId: "consent-new",
        }),
      ])
    );
  });

  it("creates one global account and per-user access links when two users share accountId", async () => {
    prisma.resource.findMany.mockResolvedValue([
      {
        consentId: "consent-a",
        resourceId: "shared-acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockResolvedValue({
      id: "shared-acc-1",
      accountId: "shared-acc-1",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    });
    const approved = [
      {
        consentId: "consent-a",
        brandId: "consent-a",
        statusUpdatedAt: new Date("2025-01-01T00:00:00Z"),
        permissions: [
          "ACCOUNTS_READ",
          "ACCOUNTS_BALANCES_READ",
          "ACCOUNTS_TRANSACTIONS_READ",
        ],
      },
    ];
    await syncAccountDetailsForUser(approved, "user-a");
    await syncAccountDetailsForUser(
      [
        {
          ...approved[0],
          consentId: "consent-b",
          statusUpdatedAt: new Date("2025-01-02T00:00:00Z"),
        },
      ],
      "user-b"
    );

    expect(prisma.account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          brandId_accountId: {
            brandId: "consent-a",
            accountId: "shared-acc-1",
          },
        },
      })
    );
    expect(prisma.userAccountAccess.createMany).toHaveBeenCalledTimes(2);
    expect(prisma.userAccountAccess.createMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: [
          expect.objectContaining({
            userId: "user-a",
            accountId: "shared-acc-1",
          }),
        ],
      })
    );
    expect(prisma.userAccountAccess.createMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: [
          expect.objectContaining({
            userId: "user-b",
            accountId: "shared-acc-1",
          }),
        ],
      })
    );
  });

  it("syncAccountDetailsForUser keeps cross-brand accountId collisions as separate accounts", async () => {
    const resourceInventory = new Map([
      [
        "consent-brand-a",
        [
          {
            consentId: "consent-brand-a",
            resourceId: "shared-external-account",
            type: ResourceType.ACCOUNT,
            status: ResourceStatus.AVAILABLE,
          },
        ],
      ],
      [
        "consent-brand-b",
        [
          {
            consentId: "consent-brand-b",
            resourceId: "shared-external-account",
            type: ResourceType.ACCOUNT,
            status: ResourceStatus.AVAILABLE,
          },
        ],
      ],
    ]);
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockImplementation(
      ({
        where,
      }: {
        where: { brandId_accountId: { brandId: string; accountId: string } };
      }) =>
        Promise.resolve({
          id: `db-${where.brandId_accountId.brandId}`,
          accountId: where.brandId_accountId.accountId,
          brandId: where.brandId_accountId.brandId,
          lastTransactionUpdate: null,
          lastTransactionSync: null,
        })
    );

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-brand-a",
          brandId: "brand-a",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-01T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
        {
          consentId: "consent-brand-b",
          brandId: "brand-b",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-02T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1",
      resourceInventory
    );

    expect(prisma.account.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.account.upsert).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          brandId_accountId: {
            brandId: "brand-a",
            accountId: "shared-external-account",
          },
        },
      })
    );
    expect(prisma.account.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          brandId_accountId: {
            brandId: "brand-b",
            accountId: "shared-external-account",
          },
        },
      })
    );
    expect(result.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "db-brand-a",
          accountId: "shared-external-account",
          consentId: "consent-brand-a",
        }),
        expect.objectContaining({
          id: "db-brand-b",
          accountId: "shared-external-account",
          consentId: "consent-brand-b",
        }),
      ])
    );
  });

  it("syncAccountDetailsForUser skips refresh for fresh details within 7-day window", async () => {
    prisma.account.findMany.mockResolvedValueOnce([
      {
        id: "acc-1",
        accountId: "acc-1",
        brandId: "consent-new",
        consentId: "consent-new",
        detailsSyncedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        brandId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(accountsApi.getAccountById).not.toHaveBeenCalled();
    expect(prisma.account.upsert).not.toHaveBeenCalled();
    expect(result.synced).toBe(0);
    expect(result.skippedFresh).toBe(1);
    expect(result.accounts).toEqual([
      expect.objectContaining({ accountId: "acc-1", consentId: "consent-new" }),
    ]);
  });

  it("syncAccountDetailsForUser refreshes when details are exactly 7 UTC days old", async () => {
    const now = new Date();
    const nowUtcDay = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate()
    );
    prisma.account.findMany.mockResolvedValueOnce([
      {
        id: "acc-1",
        accountId: "acc-1",
        brandId: "consent-new",
        consentId: "consent-new",
        detailsSyncedAt: new Date(nowUtcDay - 7 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockResolvedValueOnce({
      id: "acc-1",
      accountId: "acc-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(accountsApi.getAccountById).toHaveBeenCalledWith(
      "consent-new",
      "acc-1"
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("syncAccountDetailsForUser refreshes when existing detailsSyncedAt is null", async () => {
    prisma.account.findMany.mockResolvedValueOnce([
      {
        id: "acc-1",
        accountId: "acc-1",
        brandId: "consent-new",
        consentId: "consent-new",
        detailsSyncedAt: null,
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockResolvedValueOnce({
      id: "acc-1",
      accountId: "acc-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(accountsApi.getAccountById).toHaveBeenCalledWith(
      "consent-new",
      "acc-1"
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("syncAccountDetailsForUser refreshes when details are stale", async () => {
    prisma.account.findMany.mockResolvedValueOnce([
      {
        id: "acc-1",
        accountId: "acc-1",
        brandId: "consent-new",
        consentId: "consent-new",
        detailsSyncedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockResolvedValueOnce({
      id: "acc-1",
      accountId: "acc-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(accountsApi.getAccountById).toHaveBeenCalledWith(
      "consent-new",
      "acc-1"
    );
    expect(prisma.account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ detailsSyncedAt: expect.any(Date) }),
      })
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("syncAccountDetailsForUser keeps details fresh but updates account access to newer consent", async () => {
    prisma.account.findMany.mockResolvedValueOnce([
      {
        id: "acc-1",
        accountId: "acc-1",
        brandId: "consent-new",
        detailsSyncedAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
      },
    ]);
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        accountId: "acc-1",
        accountDbId: "acc-1",
        consentId: "consent-old",
        account: { brandId: "consent-new" },
        consent: {
          status: ConsentStatus.AUTHORISED,
          statusUpdateDateTime: new Date("2025-01-01T00:00:00Z"),
        },
      },
    ]);
    prisma.userAccountAccess.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        brandId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-10T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(accountsApi.getAccountById).not.toHaveBeenCalled();
    expect(prisma.account.upsert).not.toHaveBeenCalled();
    expect(prisma.userAccountAccess.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "user-1",
          accountDbId: "acc-1",
          consentId: "consent-old",
        },
        data: { consentId: "consent-new" },
      })
    );
    expect(result.synced).toBe(0);
    expect(result.skippedFresh).toBe(1);
  });

  it("syncAccountDetailsForUser preloads access links once and batches creations", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-new",
        resourceId: "acc-2",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    prisma.account.upsert
      .mockResolvedValueOnce({
        id: "acc-1",
        accountId: "acc-1",
        brandId: "consent-new",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
      })
      .mockResolvedValueOnce({
        id: "acc-2",
        accountId: "acc-2",
        brandId: "consent-new",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
      });
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([]);

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-10T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(prisma.userAccountAccess.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.userAccountAccess.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-1",
          accountId: { in: expect.arrayContaining(["acc-1", "acc-2"]) },
        }),
      })
    );
    expect(prisma.userAccountAccess.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.userAccountAccess.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          userId: "user-1",
          accountId: "acc-1",
          consentId: "consent-new",
        }),
        expect.objectContaining({
          userId: "user-1",
          accountId: "acc-2",
          consentId: "consent-new",
        }),
      ]),
      skipDuplicates: true,
    });
    expect(prisma.userAccountAccess.findUnique).not.toHaveBeenCalled();
    expect(result.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: "acc-1",
          consentId: "consent-new",
        }),
        expect.objectContaining({
          accountId: "acc-2",
          consentId: "consent-new",
        }),
      ])
    );
  });

  it("syncAccountDetailsForUser keeps AUTHORISED precedence during batch resolution", async () => {
    prisma.resource.findMany
      .mockResolvedValueOnce([
        {
          consentId: "consent-rejected-newer",
          resourceId: "acc-1",
          type: "ACCOUNT",
          status: "AVAILABLE",
        },
      ])
      .mockResolvedValueOnce([
        {
          consentId: "consent-authorised-older",
          resourceId: "acc-1",
          type: "ACCOUNT",
          status: "AVAILABLE",
        },
      ]);
    prisma.account.upsert.mockResolvedValue({
      id: "acc-1",
      accountId: "acc-1",
      brandId: "brand-shared",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    });
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        accountId: "acc-1",
        accountDbId: "acc-1",
        consentId: "consent-rejected-newer",
        account: { brandId: "brand-shared" },
        consent: {
          status: ConsentStatus.REJECTED,
          statusUpdateDateTime: new Date("2025-01-20T00:00:00Z"),
        },
      },
    ]);

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-rejected-newer",
          brandId: "brand-shared",
          status: ConsentStatus.REJECTED,
          statusUpdatedAt: new Date("2025-01-20T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
        {
          consentId: "consent-authorised-older",
          brandId: "brand-shared",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-01T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(prisma.userAccountAccess.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.userAccountAccess.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "user-1",
          accountDbId: "acc-1",
          consentId: "consent-rejected-newer",
        },
        data: { consentId: "consent-authorised-older" },
      })
    );
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: "acc-1",
          consentId: "consent-authorised-older",
        }),
      ])
    );
  });

  it("syncAccountDetailsForUser keeps only latest winner consent in result accounts", async () => {
    prisma.resource.findMany
      .mockResolvedValueOnce([
        {
          consentId: "consent-authorised-older",
          resourceId: "acc-1",
          type: "ACCOUNT",
          status: "AVAILABLE",
        },
      ])
      .mockResolvedValueOnce([
        {
          consentId: "consent-authorised-newer",
          resourceId: "acc-1",
          type: "ACCOUNT",
          status: "AVAILABLE",
        },
      ]);
    prisma.account.upsert.mockResolvedValue({
      id: "acc-1",
      accountId: "acc-1",
      brandId: "brand-shared",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    });
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        accountId: "acc-1",
        accountDbId: "acc-1",
        consentId: "consent-authorised-older",
        account: { brandId: "brand-shared" },
        consent: {
          status: ConsentStatus.AUTHORISED,
          statusUpdateDateTime: new Date("2025-01-01T00:00:00Z"),
        },
      },
    ]);

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-authorised-older",
          brandId: "brand-shared",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-01T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
        {
          consentId: "consent-authorised-newer",
          brandId: "brand-shared",
          status: ConsentStatus.AUTHORISED,
          statusUpdatedAt: new Date("2025-01-20T00:00:00Z"),
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(prisma.userAccountAccess.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "user-1",
          accountDbId: "acc-1",
          consentId: "consent-authorised-older",
        },
        data: { consentId: "consent-authorised-newer" },
      })
    );
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]?.consentId).toBe("consent-authorised-newer");
  });

  it("syncAccountDetailsForUser propagates access batch persist errors and captures context", async () => {
    const batchError = new Error("createMany failed");
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "acc-1",
        type: "ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    prisma.account.upsert.mockResolvedValueOnce({
      id: "acc-1",
      accountId: "acc-1",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    });
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([]);
    prisma.userAccountAccess.createMany.mockRejectedValueOnce(batchError);

    await expect(
      syncAccountDetailsForUser(
        [
          {
            consentId: "consent-new",
            brandId: "consent-new",
            status: ConsentStatus.AUTHORISED,
            statusUpdatedAt: new Date("2025-01-10T00:00:00Z"),
            permissions: [
              "ACCOUNTS_READ",
              "ACCOUNTS_BALANCES_READ",
              "ACCOUNTS_TRANSACTIONS_READ",
            ],
          },
        ],
        "user-1"
      )
    ).rejects.toThrow("createMany failed");

    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "syncAccountDetailsForUser.accessBatchPersist",
        }),
        extra: expect.objectContaining({
          userId: "user-1",
        }),
      })
    );
  });

  it("syncs credit cards from available resources and refreshes payment methods", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-new",
        resourceId: "card-old",
        type: "CREDIT_CARD_ACCOUNT",
        status: "UNAVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [
        {
          identificationNumber: "pm-1",
          isMultipleCreditCard: false,
        },
      ],
    });
    prisma.creditCard.upsert.mockResolvedValue({
      id: "card-1",
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledTimes(1);
    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-new",
      "card-1"
    );
    expect(prisma.creditCard.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          brandName: null,
          companyCnpj: null,
          detailsSyncedAt: expect.any(Date),
        }),
        update: expect.objectContaining({
          consentId: "consent-new",
          detailsSyncedAt: expect.any(Date),
        }),
      })
    );
    expect(prisma.paymentMethod.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_identificationNumber: {
            creditCardId: "card-1",
            identificationNumber: "pm-1",
          },
        },
        update: {
          isMultipleCreditCard: false,
        },
      })
    );
    expect(prisma.paymentMethod.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          creditCardId: "card-1",
          identificationNumber: { notIn: ["pm-1"] },
        }),
      })
    );
    expect(result.creditCards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "card-1",
          creditCardAccountId: "card-1",
          consentId: "consent-new",
        }),
      ])
    );
  });

  it("scopes payment method identificationNumber by creditCardId without moving ownership", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-2",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 2",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [
        {
          identificationNumber: "1234",
          isMultipleCreditCard: true,
        },
      ],
    });
    prisma.creditCard.upsert.mockResolvedValueOnce({
      id: "card-2",
      creditCardAccountId: "card-2",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(prisma.paymentMethod.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_identificationNumber: {
            creditCardId: "card-2",
            identificationNumber: "1234",
          },
        },
        update: {
          isMultipleCreditCard: true,
        },
      })
    );
  });

  it("syncCreditCardDetailsForUser skips refresh for fresh details within 7-day window", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-new",
        detailsSyncedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        brandId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(creditCardsApi.getCreditCardById).not.toHaveBeenCalled();
    expect(prisma.creditCard.upsert).not.toHaveBeenCalled();
    expect(result.synced).toBe(0);
    expect(result.skippedFresh).toBe(1);
    expect(result.creditCards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "card-1",
          creditCardAccountId: "card-1",
          consentId: "consent-new",
        }),
      ])
    );
  });

  it("syncCreditCardDetailsForUser refreshes when details are exactly 7 UTC days old", async () => {
    const now = new Date();
    const nowUtcDay = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate()
    );
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-new",
        detailsSyncedAt: new Date(nowUtcDay - 7 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [],
    });
    prisma.creditCard.upsert.mockResolvedValueOnce({
      id: "card-1",
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-new",
      "card-1"
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("syncCreditCardDetailsForUser refreshes when existing detailsSyncedAt is null", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-new",
        detailsSyncedAt: null,
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [],
    });
    prisma.creditCard.upsert.mockResolvedValueOnce({
      id: "card-1",
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-new",
      "card-1"
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("syncCreditCardDetailsForUser refreshes when details are stale", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-new",
        detailsSyncedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [],
    });
    prisma.creditCard.upsert.mockResolvedValueOnce({
      id: "card-1",
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-new",
      "card-1"
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("syncCreditCardDetailsForUser refreshes when consentId changed even if details are fresh", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-old",
        detailsSyncedAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [],
    });
    prisma.creditCard.upsert.mockResolvedValueOnce({
      id: "card-1",
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      brandId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-new",
      "card-1"
    );
    expect(result.synced).toBe(1);
    expect(result.skippedFresh).toBe(0);
  });

  it("counts incomplete credit card details as failed and skips upsert", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-new",
        resourceId: "card-1",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [],
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          brandId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.synced).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.creditCards).toEqual([]);
    expect(prisma.creditCard.upsert).not.toHaveBeenCalled();
  });

  it("skips in-flight credit-card upserts in the same batch once consent gets rejected", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-card-unhealthy",
        resourceId: "card-fails",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
      {
        consentId: "consent-card-unhealthy",
        resourceId: "card-late",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockImplementation(
      async (_consentId: string, resourceId: string) => {
        if (resourceId === "card-fails") {
          throw new Error("401 expired");
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        return {
          name: "Card Late",
          productType: "CREDITO",
          productAdditionalInfo: "Gold",
          creditCardNetwork: "VISA",
          networkAdditionalInfo: "Info",
          paymentMethod: [],
        };
      }
    );

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-card-unhealthy",
          brandId: "consent-card-unhealthy",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(result.failed).toBe(1);
    expect(result.rejectedConsentIds).toEqual(["consent-card-unhealthy"]);
    expect(prisma.creditCard.upsert).not.toHaveBeenCalled();
    expect(prisma.consent.update).toHaveBeenCalledTimes(1);
  });
});

describe("buildAvailableResourceKeySet", () => {
  it("builds keys for available resources by type", () => {
    const byConsent = new Map<
      string,
      Array<{
        consentId: string;
        resourceId: string;
        type: ResourceType;
        status: ResourceStatus;
      }>
    >([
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
      [
        "consent-2",
        [
          {
            consentId: "consent-2",
            resourceId: "acc-3",
            type: ResourceType.ACCOUNT,
            status: ResourceStatus.AVAILABLE,
          },
        ],
      ],
    ]);

    const accountKeys = buildAvailableResourceKeySet(
      byConsent,
      ResourceType.ACCOUNT
    );
    const cardKeys = buildAvailableResourceKeySet(
      byConsent,
      ResourceType.CREDIT_CARD_ACCOUNT
    );

    expect(accountKeys).toEqual(
      new Set(["consent-1:acc-1", "consent-2:acc-3"])
    );
    expect(cardKeys).toEqual(new Set(["consent-1:card-1"]));
  });
});

describe("sync-steps transactions pagination", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.transaction.findMany.mockResolvedValue([]);
    prisma.transaction.findUnique.mockResolvedValue(null);
    prisma.transaction.create.mockResolvedValue({});
    prisma.transaction.update.mockResolvedValue({});
    prisma.userAccountAccess.findMany.mockResolvedValue([]);
    prisma.account.update.mockResolvedValue({});
  });

  it("merges Itaú account processing and settled aliases into the existing canonical transaction", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        consentId: "consent-1",
        accountId: "acc-1",
        accountDbId: "account-db-1",
        account: { brandName: "Itaú" },
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    prisma.transaction.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "db-processing",
          transactionId: "itau-processing-id",
          providerDedupeKey: null,
          providerTransactionIds: ["itau-processing-id"],
          completedAuthorisedPaymentType: "TRANSACAO_PROCESSANDO",
          creditDebitType: "CREDITO",
          transactionName: "REMUNERACAO/SALARIO",
          type: "FOLHA_PAGAMENTO",
          amount: 8644.62,
          currency: "BRL",
          transactionDateTime: new Date("2026-05-04T10:00:00.000Z"),
          accountId: "acc-1",
          accountDbId: "account-db-1",
          partieCnpjCpf: null,
          partiePersonType: null,
          partieCompeCode: null,
          partieBranchCode: null,
          partieNumber: null,
          partieCheckDigit: null,
        },
      ]);
    accountsApi.getTransactionsCurrent.mockResolvedValueOnce({
      data: [
        {
          transactionId: "itau-settled-id",
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
          creditDebitType: "CREDITO",
          transactionName: "REMUNERACAO/SALARIO",
          type: "FOLHA_PAGAMENTO",
          transactionAmount: { amount: "8644.62", currency: "BRL" },
          transactionDateTime: "2026-05-05T09:00:00.000Z",
          partieCnpjCpf: "",
          partiePersonType: "PESSOA_NATURAL",
          partieCompeCode: "",
          partieBranchCode: "",
          partieNumber: "",
          partieCheckDigit: "",
        },
      ],
      links: {},
    });

    const result = await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: new Date("2026-05-04T00:00:00.000Z"),
        lastTransactionSync: new Date(),
        userId: "user-1",
      },
    ]);

    expect(result.failed).toBe(0);
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "db-processing" },
        data: expect.objectContaining({
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
          transactionName: "REMUNERACAO/SALARIO",
          providerDedupeKey:
            "itau-account-alias|acc-1|2026-05-04|8644.62|BRL|CREDITO|FOLHA_PAGAMENTO|REMUNERACAO SALARIO",
          providerTransactionIds: ["itau-processing-id", "itau-settled-id"],
        }),
      })
    );
  });

  it("does not dedupe non-Itaú account aliases by fuzzy natural fields", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        consentId: "consent-1",
        accountId: "acc-1",
        accountDbId: "account-db-1",
        account: { brandName: "Other Bank" },
        consent: { organizationName: "Other Bank" },
      },
    ]);
    prisma.transaction.findMany.mockResolvedValueOnce([]);
    accountsApi.getTransactionsCurrent.mockResolvedValueOnce({
      data: [
        {
          transactionId: "other-settled-id",
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
          creditDebitType: "CREDITO",
          transactionName: "REMUNERACAO/SALARIO",
          type: "FOLHA_PAGAMENTO",
          transactionAmount: { amount: "8644.62", currency: "BRL" },
          transactionDateTime: "2026-05-05T09:00:00.000Z",
          partieCnpjCpf: "",
          partiePersonType: "PESSOA_NATURAL",
          partieCompeCode: "",
          partieBranchCode: "",
          partieNumber: "",
          partieCheckDigit: "",
        },
      ],
      links: {},
    });

    await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: new Date("2026-05-04T00:00:00.000Z"),
        lastTransactionSync: new Date(),
        userId: "user-1",
      },
    ]);

    expect(prisma.transaction.create).toHaveBeenCalledTimes(1);
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it("merges Itaú aliases when the existing row is settled and the incoming row is processing", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        consentId: "consent-1",
        accountId: "acc-1",
        accountDbId: "account-db-1",
        account: { brandName: "Itaú" },
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    prisma.transaction.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "db-settled",
          transactionId: "itau-settled-id",
          providerDedupeKey: null,
          providerTransactionIds: ["itau-settled-id"],
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
          creditDebitType: "CREDITO",
          transactionName: "REMUNERACAO/SALARIO",
          type: "FOLHA_PAGAMENTO",
          amount: 8644.62,
          currency: "BRL",
          transactionDateTime: new Date("2026-05-05T09:00:00.000Z"),
          accountId: "acc-1",
          accountDbId: "account-db-1",
          partieCnpjCpf: null,
          partiePersonType: null,
          partieCompeCode: null,
          partieBranchCode: null,
          partieNumber: null,
          partieCheckDigit: null,
        },
      ]);
    accountsApi.getTransactionsCurrent.mockResolvedValueOnce({
      data: [
        {
          transactionId: "itau-processing-id",
          completedAuthorisedPaymentType: "TRANSACAO_PROCESSANDO",
          creditDebitType: "CREDITO",
          transactionName: "REMUNERACAO/SALARIO",
          type: "FOLHA_PAGAMENTO",
          transactionAmount: { amount: "8644.62", currency: "BRL" },
          transactionDateTime: "2026-05-04T10:00:00.000Z",
          partieCnpjCpf: "",
          partiePersonType: "PESSOA_NATURAL",
          partieCompeCode: "",
          partieBranchCode: "",
          partieNumber: "",
          partieCheckDigit: "",
        },
      ],
      links: {},
    });

    const result = await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: new Date("2026-05-04T00:00:00.000Z"),
        lastTransactionSync: new Date(),
        userId: "user-1",
      },
    ]);

    expect(result.failed).toBe(0);
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "db-settled" },
        data: expect.objectContaining({
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
          providerTransactionIds: ["itau-settled-id", "itau-processing-id"],
        }),
      })
    );
  });

  it("recovers from transactionId unique races by re-reading and updating the raced row", async () => {
    const uniqueError = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    prisma.userAccountAccess.findMany.mockResolvedValueOnce([
      {
        userId: "user-1",
        consentId: "consent-1",
        accountId: "acc-1",
        accountDbId: "account-db-1",
        account: { brandName: "Other Bank" },
        consent: { organizationName: "Other Bank" },
      },
    ]);
    prisma.transaction.findMany.mockResolvedValueOnce([]);
    prisma.transaction.create.mockRejectedValueOnce(uniqueError);
    prisma.transaction.findUnique.mockResolvedValueOnce({
      id: "raced-row",
      transactionId: "race-tx",
      providerDedupeKey: null,
      providerTransactionIds: ["race-tx"],
      completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
      creditDebitType: "CREDITO",
      transactionName: "REMUNERACAO/SALARIO",
      type: "FOLHA_PAGAMENTO",
      amount: 100,
      currency: "BRL",
      transactionDateTime: new Date("2026-05-05T09:00:00.000Z"),
      accountId: "acc-1",
      accountDbId: "account-db-1",
      partieCnpjCpf: null,
      partiePersonType: null,
      partieCompeCode: null,
      partieBranchCode: null,
      partieNumber: null,
      partieCheckDigit: null,
    });
    accountsApi.getTransactionsCurrent.mockResolvedValueOnce({
      data: [
        {
          transactionId: "race-tx",
          completedAuthorisedPaymentType: "TRANSACAO_EFETIVADA",
          creditDebitType: "CREDITO",
          transactionName: "REMUNERACAO/SALARIO",
          type: "FOLHA_PAGAMENTO",
          transactionAmount: { amount: "100.00", currency: "BRL" },
          transactionDateTime: "2026-05-05T09:00:00.000Z",
          partieCnpjCpf: "",
          partiePersonType: "PESSOA_NATURAL",
          partieCompeCode: "",
          partieBranchCode: "",
          partieNumber: "",
          partieCheckDigit: "",
        },
      ],
      links: {},
    });

    const result = await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: new Date("2026-05-04T00:00:00.000Z"),
        lastTransactionSync: new Date(),
        userId: "user-1",
      },
    ]);

    expect(result.failed).toBe(0);
    expect(prisma.transaction.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accountDbId_transactionId: {
            accountDbId: "account-db-1",
            transactionId: "race-tx",
          },
        },
      })
    );
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "raced-row" },
        data: expect.objectContaining({
          transactionName: "REMUNERACAO/SALARIO",
        }),
      })
    );
  });

  it("stops when account pagination exceeds max pages", async () => {
    let page = 0;
    accountsApi.getAllTransactions.mockImplementation(async () => {
      page += 1;
      return {
        data: [],
        links: { next: `next-${page}` },
      };
    });

    const result = await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);

    expect(result.failed).toBe(1);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(100);
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          domain: "sync",
          stage: "syncAccountTransactions.account",
          severity: "non-fatal",
        }),
        extra: expect.objectContaining({
          accountId: "[REDACTED]",
          userId: "user-1",
          consentId: "[REDACTED]",
          errorType: "Error",
          errorMessage: expect.stringContaining(
            "pagination exceeded 100 pages"
          ),
          timestamp: expect.any(String),
        }),
      })
    );
  });

  it("stops after first page when account pagination has no next link", async () => {
    accountsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    const result = await syncAccountTransactions([
      {
        id: "account-db-2",
        accountId: "acc-2",
        consentId: "consent-2",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-2",
      },
    ]);

    expect(result.failed).toBe(0);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    expect(prisma.account.update).toHaveBeenCalledTimes(1);
  });

  it("fails fast when account pagination repeats links.next", async () => {
    const repeatedNextLinkWithQuery =
      "https://api.of.test/accounts/acc-1/transactions?page=2";
    const sanitizedRepeatedNextLink =
      "https://api.of.test/accounts/acc-1/transactions";

    accountsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [],
        links: { next: repeatedNextLinkWithQuery },
      })
      .mockResolvedValueOnce({
        data: [],
        links: { next: repeatedNextLinkWithQuery },
      });

    const result = await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);

    expect(result.failed).toBe(1);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(2);
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          domain: "sync",
          stage: "syncAccountTransactions.account",
          severity: "non-fatal",
        }),
        extra: expect.objectContaining({
          accountId: "[REDACTED]",
          consentId: "[REDACTED]",
          userId: "user-1",
          pageCount: 2,
          repeatedNextLink: sanitizedRepeatedNextLink,
          errorType: "Error",
          errorMessage: expect.stringContaining(
            "Cyclic account transactions pagination detected"
          ),
        }),
      })
    );
  });

  it("fails fast when account pagination forms a multi-hop A->B->A cycle", async () => {
    const linkA = "https://api.of.test/accounts/acc-3/transactions?page=A";
    const linkB = "https://api.of.test/accounts/acc-3/transactions?page=B";
    const sanitizedRepeatedNextLink =
      "https://api.of.test/accounts/acc-3/transactions";

    accountsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [],
        links: { next: linkA },
      })
      .mockResolvedValueOnce({
        data: [],
        links: { next: linkB },
      })
      .mockResolvedValueOnce({
        data: [],
        links: { next: linkA },
      });

    const result = await syncAccountTransactions([
      {
        id: "account-db-3",
        accountId: "acc-3",
        consentId: "consent-3",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-3",
      },
    ]);

    expect(result.failed).toBe(1);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(3);
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          pageCount: 3,
          repeatedNextLink: sanitizedRepeatedNextLink,
          errorMessage: expect.stringContaining(
            "Cyclic account transactions pagination detected"
          ),
        }),
      })
    );
  });

  it("isolates cyclic pagination failures to one account and keeps others syncing", async () => {
    const repeatedNextLink =
      "https://api.of.test/accounts/acc-1/transactions?page=2";

    accountsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [],
        links: { next: repeatedNextLink },
      })
      .mockResolvedValueOnce({
        data: [],
        links: { next: repeatedNextLink },
      })
      .mockResolvedValueOnce({
        data: [],
        links: {},
      });

    const result = await syncAccountTransactions([
      {
        id: "account-db-1",
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
      {
        id: "account-db-2",
        accountId: "acc-2",
        consentId: "consent-2",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-2",
      },
    ]);

    expect(result.failed).toBe(1);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(3);
    expect(prisma.account.update).toHaveBeenCalledTimes(1);
    expect(prisma.account.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "account-db-2" },
        data: expect.objectContaining({
          lastTransactionSync: expect.any(Date),
        }),
      })
    );
    expect(result.modes["acc-2"]).toBe("full");
    expect(result.modes["acc-1"]).toBeUndefined();
  });
});

describe("sync-steps credit card transactions pagination", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
  });

  it("stops after first page when credit card pagination has no next link", async () => {
    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    const result = await syncCreditCardTransactions([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
    ]);

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    expect(prisma.creditCard.update).toHaveBeenCalledTimes(1);
  });

  it("stops when credit card pagination exceeds max pages", async () => {
    creditCardsApi.getAllTransactions.mockImplementation(
      async (
        _consentId: string,
        _cardId: string,
        _searchParams: unknown,
        nextLink: string | undefined
      ) => {
        const currentPage =
          typeof nextLink === "string" && nextLink.startsWith("page-")
            ? Number(nextLink.replace("page-", ""))
            : 1;
        return {
          data: [],
          links: { next: `page-${currentPage + 1}` },
        };
      }
    );

    const result = await syncCreditCardTransactions([
      {
        id: "card-2",
        creditCardAccountId: "card-2",
        consentId: "consent-2",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-2",
        billIds: [],
      },
    ]);

    expect(result.failed).toBe(1);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(100);
    expect(prisma.creditCard.update).not.toHaveBeenCalled();
  });

  it("fails fast when credit card pagination repeats links.next", async () => {
    const repeatedNextLinkWithQuery =
      "https://api.of.test/credit-cards-accounts/card-3/transactions?cursor=opaque";
    const sanitizedRepeatedNextLink =
      "https://api.of.test/credit-cards-accounts/card-3/transactions";

    creditCardsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [],
        links: { next: repeatedNextLinkWithQuery },
      })
      .mockResolvedValueOnce({
        data: [],
        links: { next: repeatedNextLinkWithQuery },
      });

    const result = await syncCreditCardTransactions([
      {
        id: "card-3",
        creditCardAccountId: "card-3",
        consentId: "consent-3",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-3",
        billIds: [],
      },
    ]);

    expect(result.failed).toBe(1);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(2);
    expect(prisma.creditCard.update).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          domain: "sync",
          stage: "syncCreditCardTransactions.card",
          severity: "non-fatal",
        }),
        extra: expect.objectContaining({
          creditCardAccountId: "[REDACTED]",
          consentId: "[REDACTED]",
          userId: "user-3",
          pageCount: 2,
          repeatedNextLink: sanitizedRepeatedNextLink,
          errorType: "Error",
          errorMessage: expect.stringContaining(
            "Cyclic credit card transactions pagination detected"
          ),
        }),
      })
    );
  });
});

describe("sync-steps credit card transaction lookup optimization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findUnique.mockResolvedValue(null);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCardTransaction.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: data.transactionId,
          transactionId: data.transactionId,
          providerDedupeKey: data.providerDedupeKey,
          providerTransactionIds: data.providerTransactionIds,
          billId: data.billId,
          creditCardBillId: data.creditCardBillId,
        })
    );
    prisma.creditCardTransaction.update.mockResolvedValue({});
    prisma.creditCard.update.mockResolvedValue({});
  });

  const makeTransaction = (
    transactionId: string,
    overrides: Partial<CreditCardApiTransaction> = {}
  ): CreditCardApiTransaction => ({
    transactionId,
    identificationNumber: `ident-${transactionId}`,
    transactionName: `Compra ${transactionId}`,
    billId: "bill-lookup",
    creditDebitType: "DEBIT",
    transactionType: "A_VISTA",
    paymentType: "A_VISTA",
    feeType: "SEM_TAXA",
    otherCreditsType: "NAO_SE_APLICA",
    chargeNumber: 1,
    amount: { amount: "10.00", currency: "BRL" },
    brazilianAmount: { amount: "10.00", currency: "BRL" },
    transactionDateTime: "2026-04-01T10:00:00Z",
    ...overrides,
  });

  const makeCard = (overrides: Record<string, unknown> = {}) => ({
    id: "card-lookup",
    creditCardAccountId: "card-lookup-account",
    consentId: "consent-lookup",
    lastTransactionUpdate: null,
    lastTransactionSync: null,
    userId: "user-lookup",
    billIds: [],
    ...overrides,
  });

  const transactionLookupCalls = () =>
    prisma.creditCardTransaction.findMany.mock.calls.filter(
      ([args]: [{ where?: Record<string, unknown> }]) =>
        args.where &&
        ("transactionId" in args.where || "providerDedupeKey" in args.where)
    );

  it("prefetches existing credit card transactions once per lookup chunk instead of once per API page", async () => {
    creditCardsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-page-1")],
        links: { next: "page-2" },
      })
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-page-2")],
        links: {},
      });

    const result = await syncCreditCardTransactions([makeCard()]);

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(2);
    expect(transactionLookupCalls()).toHaveLength(2);
    expect(transactionLookupCalls()[0][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          creditCardId: "card-lookup",
          transactionId: { in: ["tx-page-1", "tx-page-2"] },
        }),
      })
    );
    expect(transactionLookupCalls()[1][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          creditCardId: "card-lookup",
          providerDedupeKey: { in: ["tx-page-1", "tx-page-2"] },
        }),
      })
    );
  });

  it("chunks credit card transaction prefetches at the lookup boundary", async () => {
    const transactions = Array.from({ length: 1001 }, (_, index) =>
      makeTransaction(`tx-boundary-${index}`)
    );

    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: transactions,
      links: {},
    });

    const result = await syncCreditCardTransactions([makeCard()]);
    const lookupCalls = transactionLookupCalls();

    expect(result.failed).toBe(0);
    expect(lookupCalls).toHaveLength(4);
    expect(lookupCalls[0][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          transactionId: {
            in: transactions.slice(0, 1000).map(tx => tx.transactionId),
          },
        }),
      })
    );
    expect(lookupCalls[1][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          providerDedupeKey: {
            in: transactions.slice(0, 1000).map(tx => tx.transactionId),
          },
        }),
      })
    );
    expect(lookupCalls[2][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          transactionId: { in: [transactions[1000].transactionId] },
        }),
      })
    );
    expect(lookupCalls[3][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          providerDedupeKey: { in: [transactions[1000].transactionId] },
        }),
      })
    );
  });

  it("does not treat an exactly flushed incremental response as empty", async () => {
    const transactions = Array.from({ length: 1000 }, (_, index) =>
      makeTransaction(`tx-current-flushed-${index}`)
    );

    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: transactions,
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        makeCard({
          lastTransactionUpdate: new Date("2026-03-01T00:00:00Z"),
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
        }),
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledTimes(1000);
    expect(creditCardsApi.getAllTransactions).not.toHaveBeenCalled();
  });

  it("counts duplicate transaction IDs across pages as one new persisted transaction", async () => {
    creditCardsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-duplicate")],
        links: { next: "page-2" },
      })
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-duplicate")],
        links: {},
      });

    const result = await syncCreditCardTransactions([makeCard()]);

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledTimes(1);
    expect(prisma.creditCardTransaction.update).toHaveBeenCalledTimes(1);
    expect(prisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastTransactionUpdate: new Date("2026-04-01T10:00:00Z"),
        }),
      })
    );
  });

  it("does not advance lastTransactionUpdate when all returned transactions already exist", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [makeTransaction("tx-existing")],
      links: {},
    });
    prisma.creditCardTransaction.findMany
      .mockResolvedValueOnce([
        {
          id: "existing-row",
          transactionId: "tx-existing",
          providerDedupeKey: "tx-existing",
          providerTransactionIds: ["tx-existing"],
          billId: null,
          creditCardBillId: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValue([]);

    const result = await syncCreditCardTransactions(
      [
        makeCard({
          lastTransactionUpdate: new Date("2026-03-01T00:00:00Z"),
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
        }),
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.update).toHaveBeenCalledTimes(1);
    expect(prisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({
          lastTransactionUpdate: expect.any(Date),
        }),
      })
    );
  });

  it("advances lastTransactionUpdate when at least one truly new transaction is persisted", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [makeTransaction("tx-new")],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        makeCard({
          lastTransactionUpdate: new Date("2026-03-01T00:00:00Z"),
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
        }),
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledTimes(1);
    expect(prisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastTransactionUpdate: new Date("2026-04-01T10:00:00Z"),
        }),
      })
    );
  });

  it("does not persist unflushed pages or update cursors when pagination fails", async () => {
    creditCardsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-before-failure")],
        links: { next: "same-page" },
      })
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-repeated-page")],
        links: { next: "same-page" },
      });

    const result = await syncCreditCardTransactions([makeCard()]);

    expect(result.failed).toBe(1);
    expect(prisma.creditCardTransaction.create).not.toHaveBeenCalled();
    expect(prisma.creditCard.update).not.toHaveBeenCalled();
  });

  it("caps buffered full-sync transactions by flushing completed chunks before later pagination failure", async () => {
    const flushedTransactions = Array.from({ length: 1000 }, (_, index) =>
      makeTransaction(`tx-flushed-${index}`)
    );

    creditCardsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: flushedTransactions,
        links: { next: "same-page" },
      })
      .mockResolvedValueOnce({
        data: [makeTransaction("tx-repeated-page")],
        links: { next: "same-page" },
      });

    const result = await syncCreditCardTransactions([makeCard()]);

    expect(result.failed).toBe(1);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledTimes(1000);
    expect(prisma.creditCard.update).not.toHaveBeenCalled();
  });

  it("does not count invalid missing-amount transactions as new or use them for cursor advancement", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        {
          ...makeTransaction("tx-invalid"),
          amount: undefined,
        } as unknown as CreditCardApiTransaction,
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        makeCard({
          lastTransactionUpdate: new Date("2026-03-01T00:00:00Z"),
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
        }),
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(transactionLookupCalls()).toHaveLength(0);
    expect(prisma.creditCardTransaction.create).not.toHaveBeenCalled();
    expect(prisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({
          lastTransactionUpdate: expect.any(Date),
        }),
      })
    );
  });
});

describe("sync-steps credit card bills", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
  });

  it("adds new bill IDs only after successful upsert", async () => {
    creditCardsApi.getBills.mockResolvedValue([
      {
        billId: "bill-1",
        dueDate: "2024-01-10",
        billTotalAmount: { amount: "100.00", currency: "BRL" },
        billMinimumAmount: { amount: "20.00", currency: "BRL" },
        isInstalment: false,
      },
      {
        billId: "bill-2",
        dueDate: "2024-01-11",
        billTotalAmount: { amount: "200.00", currency: "BRL" },
        billMinimumAmount: { amount: "40.00", currency: "BRL" },
        isInstalment: false,
      },
    ]);

    prisma.creditCardBill.upsert.mockResolvedValueOnce({
      billId: "bill-1",
    });
    prisma.creditCardBill.upsert.mockRejectedValueOnce(
      new Error("upsert failed")
    );

    const result = await syncCreditCardBills([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
    ]);

    expect(result.synced).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.newBillIdsByCard.get("card-1")).toEqual(["bill-1"]);
  });

  it("keeps getBills exhaustion non-fatal and continues with next card", async () => {
    creditCardsApi.getBills
      .mockRejectedValueOnce(new Error("transient provider failure exhausted"))
      .mockResolvedValueOnce([
        {
          billId: "bill-2",
          dueDate: "2024-01-11",
          billTotalAmount: { amount: "200.00", currency: "BRL" },
          billMinimumAmount: { amount: "40.00", currency: "BRL" },
          isInstalment: false,
        },
      ]);
    prisma.creditCardBill.upsert.mockResolvedValueOnce({ billId: "bill-2" });

    const result = await syncCreditCardBills([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
      {
        id: "card-2",
        creditCardAccountId: "card-2",
        consentId: "consent-2",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
    ]);

    expect(result.failed).toBe(1);
    expect(result.synced).toBe(1);
    expect(result.newBillIdsByCard.get("card-2")).toEqual(["bill-2"]);
    expect(creditCardsApi.getBills).toHaveBeenNthCalledWith(
      1,
      "consent-1",
      "card-1",
      { retryTransientFailures: true }
    );
    expect(creditCardsApi.getBills).toHaveBeenNthCalledWith(
      2,
      "consent-2",
      "card-2",
      { retryTransientFailures: true }
    );
  });

  it("scopes bill upserts by creditCardAccountId and billId", async () => {
    creditCardsApi.getBills.mockResolvedValueOnce([
      {
        billId: "shared-bill",
        dueDate: "2024-01-10",
        billTotalAmount: { amount: "100.00", currency: "BRL" },
        billMinimumAmount: { amount: "20.00", currency: "BRL" },
        isInstalment: false,
      },
    ]);
    prisma.creditCardBill.upsert.mockResolvedValueOnce({
      billId: "shared-bill",
    });

    await syncCreditCardBills([
      {
        id: "card-owner-1",
        creditCardAccountId: "card-owner-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
    ]);

    expect(prisma.creditCardBill.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_billId: {
            creditCardId: "card-owner-1",
            billId: "shared-bill",
          },
        },
      })
    );
  });
});

describe("sync-steps credit card limits", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("scopes identificationNumber by creditCardAccountId", async () => {
    creditCardsApi.getLimits.mockResolvedValueOnce([
      {
        creditLineLimitType: "LIMITE_CREDITO_TOTAL",
        consolidationType: "CONSOLIDADO",
        identificationNumber: "1234",
        lineName: "CREDITO_A_VISTA",
        lineNameAdditionalInfo: null,
        isLimitFlexible: false,
        limitAmount: { amount: "1000.00", currency: "BRL" },
        usedAmount: { amount: "100.00", currency: "BRL" },
        availableAmount: { amount: "900.00", currency: "BRL" },
      },
    ]);

    const result = await syncCreditCardLimits(
      [
        {
          id: "card-owner-1",
          creditCardAccountId: "card-owner-1",
          consentId: "consent-1",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-1",
          billIds: [],
        },
      ],
      [
        {
          consentId: "consent-1",
          brandId: "consent-1",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_LIMITS_READ",
          ],
        },
      ]
    );

    expect(result.synced).toBe(1);
    expect(prisma.creditCardLimits.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_identificationNumber: {
            creditCardId: "card-owner-1",
            identificationNumber: "1234",
          },
        },
      })
    );
  });
});

describe("sync-steps credit card transaction billPostDate persistence", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: data.transactionId,
          transactionId: data.transactionId,
          providerDedupeKey: data.providerDedupeKey,
          providerTransactionIds: data.providerTransactionIds,
          billId: data.billId,
          creditCardBillId: data.creditCardBillId,
        })
    );
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
  });

  const makeTransaction = (
    overrides: Partial<CreditCardApiTransaction> = {}
  ): CreditCardApiTransaction => {
    const baseTransaction: CreditCardApiTransaction = {
      transactionId: "tx-1",
      identificationNumber: "ident-1",
      transactionName: "Cartao",
      billId: "bill-1",
      creditDebitType: "CREDIT",
      transactionType: "A_VISTA",
      paymentType: "A_PRAZO",
      feeType: "SEM_TAXA",
      otherCreditsType: "NAO_SE_APLICA",
      chargeNumber: 1,
      amount: { amount: "10.50", currency: "BRL" },
      brazilianAmount: { amount: "10.50", currency: "BRL" },
      transactionDateTime: "2026-02-01T10:00:00Z",
      billPostDate: "2026-03-10",
    };

    return {
      ...baseTransaction,
      ...overrides,
    };
  };

  it("persists normalized billPostDate from transactions-current", async () => {
    const expectedBillPostDate = new Date("2026-03-10T00:00:00Z");
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [makeTransaction()],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-1",
          creditCardAccountId: "card-1",
          consentId: "consent-1",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-1",
          billIds: ["bill-1"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billPostDate: expectedBillPostDate,
          providerDedupeKey: "tx-1",
          providerTransactionIds: ["tx-1"],
        }),
      })
    );
  });

  it("persists normalized billPostDate from bills fallback", async () => {
    const expectedBillPostDate = new Date("2026-03-11T00:00:00Z");
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        creditCardAccountId: "card-2",
        creditCardId: "card-2",
        id: "internal-bill-2",
        billId: "bill-2",
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      makeTransaction({
        transactionId: "tx-2",
        billId: "bill-2",
        billPostDate: "2026-03-11",
      }),
    ]);

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-2",
          creditCardAccountId: "card-2",
          consentId: "consent-2",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-2",
          billIds: ["bill-2"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
      "consent-2",
      "card-2",
      "bill-2"
    );
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billPostDate: expectedBillPostDate,
          providerDedupeKey: "tx-2",
          providerTransactionIds: ["tx-2"],
        }),
      })
    );
  });

  it("persists normalized billPostDate from full historical sync", async () => {
    const expectedBillPostDate = new Date("2026-03-12T00:00:00Z");
    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "tx-3",
          billId: "bill-3",
          billPostDate: "2026-03-12",
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions([
      {
        id: "card-3",
        creditCardAccountId: "card-3",
        consentId: "consent-3",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-3",
        billIds: ["bill-3"],
      },
    ]);

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billPostDate: expectedBillPostDate,
          providerDedupeKey: "tx-3",
          providerTransactionIds: ["tx-3"],
        }),
      })
    );
  });

  it("stores null when billPostDate is omitted by the provider", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "tx-4",
          billId: "bill-4",
          billPostDate: undefined,
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-4",
          creditCardAccountId: "card-4",
          consentId: "consent-4",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-4",
          billIds: ["bill-4"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billPostDate: null,
          providerDedupeKey: "tx-4",
          providerTransactionIds: ["tx-4"],
        }),
      })
    );
  });

  it("stores null when billPostDate is malformed", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "tx-5",
          billId: "bill-5",
          billPostDate: "2026-13-99",
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-5",
          creditCardAccountId: "card-5",
          consentId: "consent-5",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-5",
          billIds: ["bill-5"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billPostDate: null,
          providerDedupeKey: "tx-5",
          providerTransactionIds: ["tx-5"],
        }),
      })
    );
  });

  it("stores null bill links when the provider billId is unresolved", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "tx-unresolved-bill",
          billId: "missing-bill",
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-unresolved",
          creditCardAccountId: "card-unresolved",
          consentId: "consent-unresolved",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-unresolved",
          billIds: ["missing-bill"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billId: null,
          creditCardBillId: null,
          billIdPlaceholder: "missing-bill",
          providerDedupeKey: "tx-unresolved-bill",
          providerTransactionIds: ["tx-unresolved-bill"],
        }),
      })
    );
  });

  it("stores the internal bill link when the provider billId is resolved", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        creditCardId: "card-resolved",
        creditCardAccountId: "card-resolved",
        id: "internal-bill-resolved",
        billId: "resolved-bill",
        dueDate: new Date("2026-03-10T00:00:00Z"),
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "tx-resolved-bill",
          billId: "resolved-bill",
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-resolved",
          creditCardAccountId: "card-resolved",
          consentId: "consent-resolved",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-resolved",
          billIds: ["resolved-bill"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billId: "resolved-bill",
          creditCardBillId: "internal-bill-resolved",
          billIdPlaceholder: "resolved-bill",
          providerDedupeKey: "tx-resolved-bill",
          providerTransactionIds: ["tx-resolved-bill"],
        }),
      })
    );
  });
});

describe("sync-steps credit card transaction provider dedupe", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findUnique.mockResolvedValue(null);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCardTransaction.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: data.transactionId,
          transactionId: data.transactionId,
          providerDedupeKey: data.providerDedupeKey,
          providerTransactionIds: data.providerTransactionIds,
          billId: data.billId,
          creditCardBillId: data.creditCardBillId,
        })
    );
    prisma.creditCardTransaction.update.mockResolvedValue({});
    prisma.creditCard.update.mockResolvedValue({});
  });

  const makeTransaction = (
    overrides: Partial<CreditCardApiTransaction> = {}
  ): CreditCardApiTransaction => ({
    transactionId: "02A12345678901234567890ABCDEFGH",
    identificationNumber: "ident-1",
    transactionName: "COMPRA TESTE",
    billId: "bill-1",
    creditDebitType: "DEBIT",
    transactionType: "PAGAMENTO",
    paymentType: "A_VISTA",
    feeType: "SEM_TAXA",
    otherCreditsType: "NAO_SE_APLICA",
    chargeNumber: 1,
    amount: { amount: "10.00", currency: "BRL" },
    brazilianAmount: { amount: "10.00", currency: "BRL" },
    transactionDateTime: "2026-04-01T10:00:00Z",
    ...overrides,
  });

  it("mergesItauAliasWithoutChangingCanonicalTransactionId", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-itau",
        creditCardAccountId: "card-itau",
        brandName: "Itaú",
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "02A12345678901234567890ABCDEFGH",
        }),
        makeTransaction({
          transactionId: "02F12345678901234567890HGFEDCBA",
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-itau",
          creditCardAccountId: "card-itau",
          consentId: "consent-itau",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-itau",
          billIds: [],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledTimes(1);
    expect(prisma.creditCardTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "02A12345678901234567890ABCDEFGH" },
        data: expect.objectContaining({
          providerDedupeKey: "itau:02:12345678901234567890",
          providerTransactionIds: [
            "02A12345678901234567890ABCDEFGH",
            "02F12345678901234567890HGFEDCBA",
          ],
        }),
      })
    );
    expect(
      prisma.creditCardTransaction.update.mock.calls[0][0].data
    ).not.toHaveProperty("transactionId");
  });

  it("enrichesExistingItauAliasWithBillId", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        creditCardAccountId: "card-itau",
        creditCardId: "card-itau",
        id: "internal-bill",
        billId: "20260507",
        dueDate: new Date("2026-05-07T00:00:00Z"),
      },
    ]);
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-itau",
        creditCardAccountId: "card-itau",
        brandName: "Itaú",
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "02F12345678901234567890HGFEDCBA",
          billId: "20260507",
        }),
      ],
      links: {},
    });
    prisma.creditCardTransaction.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "canonical-row",
          transactionId: "02A12345678901234567890ABCDEFGH",
          providerDedupeKey: "itau:02:12345678901234567890",
          providerTransactionIds: ["02A12345678901234567890ABCDEFGH"],
          billId: null,
          creditCardBillId: null,
        },
      ]);

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-itau",
          creditCardAccountId: "card-itau",
          consentId: "consent-itau",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-itau",
          billIds: ["20260507"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "canonical-row" },
        data: expect.objectContaining({
          billId: "20260507",
          creditCardBillId: "internal-bill",
          billIdPlaceholder: "20260507",
        }),
      })
    );
  });

  it("doesNotMergeNonItauSameAmountTimestampNameRows", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-nubank",
        creditCardAccountId: "card-nubank",
        brandName: "Nubank",
        consent: { organizationName: "Nubank" },
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "02A12345678901234567890ABCDEFGH",
        }),
        makeTransaction({
          transactionId: "02F12345678901234567890HGFEDCBA",
        }),
      ],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-nubank",
          creditCardAccountId: "card-nubank",
          consentId: "consent-nubank",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-nubank",
          billIds: [],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenCalledTimes(2);
    expect(prisma.creditCardTransaction.update).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          providerDedupeKey: "02A12345678901234567890ABCDEFGH",
        }),
      })
    );
    expect(prisma.creditCardTransaction.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          providerDedupeKey: "02F12345678901234567890HGFEDCBA",
        }),
      })
    );
  });

  it("mergesLegacyRowFoundByRawTransactionId", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-itau",
        creditCardAccountId: "card-itau",
        brandName: "Itaú",
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "02A12345678901234567890ABCDEFGH",
        }),
      ],
      links: {},
    });
    prisma.creditCardTransaction.findMany
      .mockResolvedValueOnce([
        {
          id: "legacy-row",
          transactionId: "02A12345678901234567890ABCDEFGH",
          providerDedupeKey: null,
          providerTransactionIds: [],
          billId: null,
          creditCardBillId: null,
        },
      ])
      .mockResolvedValueOnce([]);

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-itau",
          creditCardAccountId: "card-itau",
          consentId: "consent-itau",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-itau",
          billIds: [],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "legacy-row" },
        data: expect.objectContaining({
          providerDedupeKey: "itau:02:12345678901234567890",
          providerTransactionIds: ["02A12345678901234567890ABCDEFGH"],
        }),
      })
    );
  });

  it("recoversUniqueConstraintRaceByMergingExistingProviderKey", async () => {
    const uniqueError = { code: "P2002" };
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-itau",
        creditCardAccountId: "card-itau",
        brandName: "Itaú",
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "02F12345678901234567890HGFEDCBA",
        }),
      ],
      links: {},
    });
    prisma.creditCardTransaction.create.mockRejectedValueOnce(uniqueError);
    prisma.creditCardTransaction.findUnique.mockResolvedValueOnce({
      id: "raced-row",
      transactionId: "02A12345678901234567890ABCDEFGH",
      providerDedupeKey: "itau:02:12345678901234567890",
      providerTransactionIds: ["02A12345678901234567890ABCDEFGH"],
      billId: null,
      creditCardBillId: null,
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-itau",
          creditCardAccountId: "card-itau",
          consentId: "consent-itau",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-itau",
          billIds: [],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "raced-row" },
        data: expect.objectContaining({
          providerTransactionIds: [
            "02A12345678901234567890ABCDEFGH",
            "02F12345678901234567890HGFEDCBA",
          ],
        }),
      })
    );
  });

  it("doesNotAdvanceCursorWhenOnlyItauAliasIsNew", async () => {
    prisma.creditCard.findMany.mockResolvedValueOnce([
      {
        id: "card-itau",
        creditCardAccountId: "card-itau",
        brandName: "Itaú",
        consent: { organizationName: "Itaú Unibanco" },
      },
    ]);
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [
        makeTransaction({
          transactionId: "02F12345678901234567890HGFEDCBA",
        }),
      ],
      links: {},
    });
    prisma.creditCardTransaction.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "canonical-row",
          transactionId: "02A12345678901234567890ABCDEFGH",
          providerDedupeKey: "itau:02:12345678901234567890",
          providerTransactionIds: ["02A12345678901234567890ABCDEFGH"],
          billId: null,
          creditCardBillId: null,
        },
      ]);

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-itau",
          creditCardAccountId: "card-itau",
          consentId: "consent-itau",
          lastTransactionUpdate: new Date("2026-04-01T00:00:00Z"),
          lastTransactionSync: new Date("2026-04-14T00:00:00Z"),
          userId: "user-itau",
          billIds: [],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({
          lastTransactionUpdate: expect.any(Date),
        }),
      })
    );
  });
});

describe("sync-steps credit card bill reconciliation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
    creditCardsApi.getBillTransactions.mockResolvedValue([]);
    creditCardsApi.getAllTransactions.mockResolvedValue({
      data: [],
      links: {},
    });
  });

  it("reconciles billId using stored placeholders when bills are now present", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        creditCardId: "card-1",
        creditCardAccountId: "card-1",
        id: "internal-bill-1",
        billId: "bill-1",
      },
    ]);
    prisma.creditCardTransaction.findMany.mockResolvedValueOnce([
      { transactionId: "tx-1", billIdPlaceholder: "bill-1" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 0,
    });

    const result = await syncCreditCardTransactions([
      {
        id: "card-1",
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: new Date(),
        userId: "user-1",
        billIds: ["bill-1"],
      },
    ]);

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          transactionId: { in: ["tx-1"] },
          creditCardId: "card-1",
          userId: "user-1",
          billId: null,
        }),
        data: { billId: "bill-1", creditCardBillId: "internal-bill-1" },
      })
    );
  });

  it("merges persisted billIds with partial in-memory billIds", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        creditCardId: "card-merge",
        creditCardAccountId: "card-merge",
        id: "internal-bill-memory",
        billId: "bill-memory",
        dueDate: new Date("2026-04-10T00:00:00Z"),
      },
      {
        creditCardId: "card-merge",
        creditCardAccountId: "card-merge",
        id: "internal-bill-db",
        billId: "bill-db",
        dueDate: new Date("2026-04-20T00:00:00Z"),
      },
    ]);

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-merge",
          creditCardAccountId: "card-merge",
          consentId: "consent-merge",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date(),
          userId: "user-merge",
          billIds: ["bill-memory"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
      "consent-merge",
      "card-merge",
      "bill-memory"
    );
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
      "consent-merge",
      "card-merge",
      "bill-db"
    );
    expect(prisma.creditCardTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          billIdPlaceholder: { in: ["bill-memory", "bill-db"] },
        }),
      })
    );
  });
});

describe("sync-steps bill-transactions reconciliation", () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-03T12:00:00Z"));
    jest.clearAllMocks();
    creditCardsApi.getBillTransactions.mockReset();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    creditCardsApi.getBillTransactions.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("reconciles billId from bill transactions even when placeholder is null", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        id: "internal-bill-10",
        billId: "bill-10",
        dueDate: new Date("2026-04-10T00:00:00Z"),
      },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      { transactionId: "tx-10", billId: "bill-10" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });

    const result = await reconcileCreditCardBillTransactions(
      [
        {
          id: "card-10",
          creditCardAccountId: "card-10",
          consentId: "consent-10",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-10",
          billIds: [],
        },
      ],
      new Map([["card-10", ["bill-10"]]])
    );

    expect(result.reconciledBillIds).toBe(1);
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          transactionId: { in: ["tx-10"] },
          creditCardId: "card-10",
          userId: "user-10",
          billId: null,
        }),
        data: { billId: "bill-10", creditCardBillId: "internal-bill-10" },
      })
    );
  });

  it("keeps queued bill IDs that do not have persisted due dates", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        id: "internal-bill-10",
        billId: "bill-10",
        dueDate: new Date("2026-04-10T00:00:00Z"),
      },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      { transactionId: "tx-10", billId: "bill-10" },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });

    await reconcileCreditCardBillTransactions(
      [
        {
          id: "card-10",
          creditCardAccountId: "card-10",
          consentId: "consent-10",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-10",
          billIds: [],
        },
      ],
      new Map([["card-10", ["bill-10", "bill-missing"]]])
    );

    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledTimes(2);
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
      "consent-10",
      "card-10",
      "bill-10"
    );
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
      "consent-10",
      "card-10",
      "bill-missing"
    );
  });

  it("keeps existing placeholder when bill-transactions returns a different billId", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      {
        id: "internal-bill-B",
        billId: "bill-B",
        dueDate: new Date("2026-04-10T00:00:00Z"),
      },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      { transactionId: "tx-20", billId: "bill-B" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 0,
    });

    const result = await reconcileCreditCardBillTransactions(
      [
        {
          id: "card-20",
          creditCardAccountId: "card-20",
          consentId: "consent-20",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-20",
          billIds: [],
        },
      ],
      new Map([["card-20", ["bill-B"]]])
    );

    expect(result.reconciledBillIds).toBe(1);
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          billId: null,
        }),
        data: { billId: "bill-B", creditCardBillId: "internal-bill-B" },
      })
    );
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          billIdPlaceholder: null,
        }),
        data: { billIdPlaceholder: "bill-B" },
      })
    );
    expect(result.reconciledBillPlaceholders).toBe(0);
  });

  it("skips out-of-window bills during reconciliation", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-03T12:00:00Z"));
    const infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});

    try {
      prisma.creditCardBill.findMany.mockResolvedValueOnce([
        {
          id: "internal-bill-old",
          billId: "bill-old",
          dueDate: new Date("2026-02-15T00:00:00Z"),
        },
      ]);

      const result = await reconcileCreditCardBillTransactions(
        [
          {
            id: "card-old",
            creditCardAccountId: "card-old",
            consentId: "consent-old",
            lastTransactionUpdate: null,
            lastTransactionSync: null,
            userId: "user-old",
            billIds: [],
          },
        ],
        new Map([["card-old", ["bill-old"]]])
      );

      expect(result).toEqual({
        reconciledBillIds: 0,
        reconciledBillPlaceholders: 0,
      });
      expect(creditCardsApi.getBillTransactions).not.toHaveBeenCalled();
      expect(infoSpy).toHaveBeenCalledWith(
        "Skipping bill-transactions reconciliation for out-of-window bills",
        expect.objectContaining({
          reason: "due_date_outside_reconciliation_window",
          skippedBillsCount: 1,
          cutoffDate: "2026-02-22",
          windowDays: 40,
        })
      );
    } finally {
      infoSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it("keeps bills eligible on the 40-day cutoff boundary", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-03T12:00:00Z"));
    try {
      prisma.creditCardBill.findMany.mockResolvedValueOnce([
        {
          id: "internal-bill-boundary",
          billId: "bill-boundary",
          dueDate: new Date("2026-02-22T00:00:00Z"),
        },
      ]);
      creditCardsApi.getBillTransactions.mockResolvedValueOnce([
        { transactionId: "tx-boundary", billId: "bill-boundary" },
      ]);
      prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
        count: 1,
      });

      await reconcileCreditCardBillTransactions(
        [
          {
            id: "card-boundary",
            creditCardAccountId: "card-boundary",
            consentId: "consent-boundary",
            lastTransactionUpdate: null,
            lastTransactionSync: null,
            userId: "user-boundary",
            billIds: [],
          },
        ],
        new Map([["card-boundary", ["bill-boundary"]]])
      );

      expect(creditCardsApi.getBillTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
        "consent-boundary",
        "card-boundary",
        "bill-boundary"
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("reconciles only in-window bills when persisted set mixes eligible and ineligible due dates", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-03T12:00:00Z"));
    const infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});

    try {
      prisma.creditCardBill.findMany.mockResolvedValueOnce([
        {
          id: "internal-bill-eligible",
          billId: "bill-eligible",
          dueDate: new Date("2026-03-10T00:00:00Z"),
        },
        {
          id: "internal-bill-old",
          billId: "bill-old",
          dueDate: new Date("2026-02-20T00:00:00Z"),
        },
      ]);
      creditCardsApi.getBillTransactions.mockResolvedValueOnce([
        { transactionId: "tx-eligible", billId: "bill-eligible" },
      ]);
      prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
        count: 1,
      });

      await reconcileCreditCardBillTransactions(
        [
          {
            id: "card-mixed",
            creditCardAccountId: "card-mixed",
            consentId: "consent-mixed",
            lastTransactionUpdate: null,
            lastTransactionSync: null,
            userId: "user-mixed",
            billIds: [],
          },
        ],
        new Map([["card-mixed", ["bill-eligible", "bill-old"]]])
      );

      expect(creditCardsApi.getBillTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
        "consent-mixed",
        "card-mixed",
        "bill-eligible"
      );
      expect(infoSpy).toHaveBeenCalledWith(
        "Skipping bill-transactions reconciliation for out-of-window bills",
        expect.objectContaining({
          skippedBillsCount: 1,
          cutoffDate: "2026-02-22",
        })
      );
    } finally {
      infoSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it("skips bills due one day before the 40-day cutoff boundary", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-03T12:00:00Z"));
    const infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});

    try {
      prisma.creditCardBill.findMany.mockResolvedValueOnce([
        {
          billId: "bill-before-boundary",
          dueDate: new Date("2026-02-21T00:00:00Z"),
        },
      ]);

      const result = await reconcileCreditCardBillTransactions(
        [
          {
            id: "card-before-boundary",
            creditCardAccountId: "card-before-boundary",
            consentId: "consent-before-boundary",
            lastTransactionUpdate: null,
            lastTransactionSync: null,
            userId: "user-before-boundary",
            billIds: [],
          },
        ],
        new Map([["card-before-boundary", ["bill-before-boundary"]]])
      );

      expect(result).toEqual({
        reconciledBillIds: 0,
        reconciledBillPlaceholders: 0,
      });
      expect(creditCardsApi.getBillTransactions).not.toHaveBeenCalled();
      expect(infoSpy).toHaveBeenCalledWith(
        "Skipping bill-transactions reconciliation for out-of-window bills",
        expect.objectContaining({
          skippedBillsCount: 1,
          cutoffDate: "2026-02-22",
        })
      );
    } finally {
      infoSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it("does not capture expected old-bill query-limit errors in Sentry", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      { billId: "bill-query-limit", dueDate: new Date("2026-04-20T00:00:00Z") },
    ]);
    creditCardsApi.getBillTransactions.mockRejectedValueOnce(
      makeExpectedBillTransactionsQueryLimitError()
    );

    const result = await reconcileCreditCardBillTransactions(
      [
        {
          id: "card-query-limit",
          creditCardAccountId: "card-query-limit",
          consentId: "consent-query-limit",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-query-limit",
          billIds: [],
        },
      ],
      new Map([["card-query-limit", ["bill-query-limit"]]])
    );

    expect(result).toEqual({
      reconciledBillIds: 0,
      reconciledBillPlaceholders: 0,
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});

const makeExpectedBillTransactionsQueryLimitError = () => ({
  response: {
    status: 422,
    data: {
      errors: [
        {
          code: "UNPROCESSABLE_ENTITY",
          detail: "Request is outside the transaction query limit",
        },
      ],
    },
  },
  message: "Unprocessable entity",
});

const minimalCreditCardTx = (id: string) => ({
  transactionId: id,
  transactionName: "Compra",
  transactionDateTime: "2026-04-20T00:00:00Z",
  creditDebitType: "DEBITO",
  transactionType: "OUTROS",
  paymentType: null,
  feeType: null,
  otherCreditsType: null,
  identificationNumber: null,
  billId: null,
  billPostDate: null,
  amount: { amount: "10.00", currency: "BRL" },
  brazilianAmount: { amount: "10.00", currency: "BRL" },
  payeeMCC: null,
  chargeIdentificator: null,
  chargeNumber: null,
});

describe("syncCreditCardTransactions full-sync parameter names", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    creditCardsApi.getCurrentTransactions.mockReset();
    creditCardsApi.getBillTransactions.mockReset();
    creditCardsApi.getAllTransactions.mockReset();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.create.mockResolvedValue({});
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
    creditCardsApi.getBillTransactions.mockResolvedValue([]);
  });

  it("sends fromTransactionDate and toTransactionDate (not fromBookingDate/toBookingDate) to the credit card transactions endpoint", async () => {
    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    await syncCreditCardTransactions([
      {
        id: "card-params",
        creditCardAccountId: "card-params",
        consentId: "consent-params",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-params",
        billIds: [],
      },
    ]);

    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    const searchParams: URLSearchParams =
      creditCardsApi.getAllTransactions.mock.calls[0][2];
    expect(searchParams.has("fromTransactionDate")).toBe(true);
    expect(searchParams.has("toTransactionDate")).toBe(true);
    expect(searchParams.has("fromBookingDate")).toBe(false);
    expect(searchParams.has("toBookingDate")).toBe(false);
  });

  it("uses Brazil-local today for credit-card full-sync toTransactionDate", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-05-01T01:08:23.348Z"));

    try {
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      await syncCreditCardTransactions([
        {
          id: "card-brazil-today",
          creditCardAccountId: "card-brazil-today",
          consentId: "consent-brazil-today",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-brazil-today",
          billIds: [],
        },
      ]);

      expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
      const searchParams: URLSearchParams =
        creditCardsApi.getAllTransactions.mock.calls[0][2];
      expect(searchParams.get("toTransactionDate")).toBe("2026-04-30");
      expect(searchParams.has("fromTransactionDate")).toBe(true);
      expect(searchParams.has("fromBookingDate")).toBe(false);
      expect(searchParams.has("toBookingDate")).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("sends fromTransactionDate and toTransactionDate for credit-card full fallback", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });
    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    await syncCreditCardTransactions(
      [
        {
          id: "card-fallback-params",
          creditCardAccountId: "card-fallback-params",
          consentId: "consent-fallback-params",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-29T00:00:00Z"),
          userId: "user-fallback-params",
          billIds: [],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(creditCardsApi.getCurrentTransactions).toHaveBeenCalledTimes(1);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    const searchParams: URLSearchParams =
      creditCardsApi.getAllTransactions.mock.calls[0][2];
    expect(searchParams.has("fromTransactionDate")).toBe(true);
    expect(searchParams.has("toTransactionDate")).toBe(true);
    expect(searchParams.has("fromBookingDate")).toBe(false);
    expect(searchParams.has("toBookingDate")).toBe(false);
  });

  it("does not capture expected old-bill query-limit errors in Sentry", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });
    creditCardsApi.getBillTransactions.mockRejectedValue(
      makeExpectedBillTransactionsQueryLimitError()
    );
    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "card-query-limit",
          creditCardAccountId: "card-query-limit",
          consentId: "consent-query-limit",
          lastTransactionUpdate: null,
          lastTransactionSync: new Date("2026-04-29T00:00:00Z"),
          userId: "user-query-limit",
          billIds: ["bill-query-limit"],
        },
      ],
      { freshnessDays: 365 }
    );

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("skips known out-of-window bill transaction calls when dueDate is available", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-03T12:00:00Z"));

    try {
      prisma.creditCardBill.findMany.mockResolvedValue([
        {
          creditCardId: "card-old",
          creditCardAccountId: "card-old",
          id: "internal-bill-old",
          billId: "bill-old",
          dueDate: new Date("2026-02-15T00:00:00Z"),
        },
      ]);
      creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      await syncCreditCardTransactions(
        [
          {
            id: "card-old",
            creditCardAccountId: "card-old",
            consentId: "consent-old",
            lastTransactionUpdate: null,
            lastTransactionSync: new Date("2026-04-02T00:00:00Z"),
            userId: "user-old",
            billIds: ["bill-old"],
          },
        ],
        { freshnessDays: 365 }
      );

      expect(creditCardsApi.getBillTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("triggers a full sync when there is a gap between lastTransactionUpdate and the incremental window", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      // lastTransactionSync is recent (fresh = true), but lastTransactionUpdate is
      // 20 days ago — larger than the 6-day freshness window — so a gap exists.
      await syncCreditCardTransactions([
        {
          id: "card-gap",
          creditCardAccountId: "card-gap",
          consentId: "consent-gap",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-09T00:00:00Z"),
          userId: "user-gap",
          billIds: [],
        },
      ]);

      // getAllTransactions (full sync path) must have been called instead of
      // getCurrentTransactions (incremental path).
      expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getCurrentTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("does NOT trigger gap detection when lastTransactionUpdate is null (new card stays incremental)", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      // Return a transaction so the incremental path completes without falling back to full.
      creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
        data: [minimalCreditCardTx("tx-null-1")],
      });

      await syncCreditCardTransactions([
        {
          id: "card-null-update",
          creditCardAccountId: "card-null-update",
          consentId: "consent-null-update",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: null,
          userId: "user-null-update",
          billIds: [],
        },
      ]);

      // lastTransactionUpdate === null: hasGap guard short-circuits, stays incremental.
      expect(creditCardsApi.getCurrentTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getAllTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("triggers gap detection when gap is exactly freshnessDays (boundary: inclusive >= threshold)", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      // gap = differenceInDays(Apr29-6d=Apr23, Apr17) = 6 = exactly freshnessDays → >= freshnessDays → full sync
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      await syncCreditCardTransactions([
        {
          id: "card-boundary",
          creditCardAccountId: "card-boundary",
          consentId: "consent-boundary",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-17T00:00:00Z"),
          userId: "user-boundary",
          billIds: [],
        },
      ]);

      expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getCurrentTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("triggers gap detection when gap is freshnessDays + 1 (just over the boundary)", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      // gap = differenceInDays(Apr23, Apr16) = 7 > 6 (freshnessDays) → triggers full sync
      await syncCreditCardTransactions([
        {
          id: "card-over-boundary",
          creditCardAccountId: "card-over-boundary",
          consentId: "consent-over-boundary",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-16T00:00:00Z"),
          userId: "user-over-boundary",
          billIds: [],
        },
      ]);

      expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getCurrentTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("stays incremental when gap is freshnessDays - 1 (one below the boundary)", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      // gap = differenceInDays(Apr23, Apr18) = 5 < 6 (freshnessDays) → stays incremental
      creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
        data: [minimalCreditCardTx("tx-below-boundary-1")],
      });

      await syncCreditCardTransactions([
        {
          id: "card-below-boundary",
          creditCardAccountId: "card-below-boundary",
          consentId: "consent-below-boundary",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-18T00:00:00Z"),
          userId: "user-below-boundary",
          billIds: [],
        },
      ]);

      expect(creditCardsApi.getCurrentTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getAllTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("fresh card with recent lastTransactionUpdate hits getCurrentTransactions only", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      // lastTransactionUpdate = yesterday, fresh = true, no gap.
      // Return a transaction so the incremental path completes without falling back to full.
      creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
        data: [minimalCreditCardTx("tx-fresh-recent-1")],
      });

      await syncCreditCardTransactions([
        {
          id: "card-fresh-recent",
          creditCardAccountId: "card-fresh-recent",
          consentId: "consent-fresh-recent",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-28T00:00:00Z"),
          userId: "user-fresh-recent",
          billIds: [],
        },
      ]);

      expect(creditCardsApi.getCurrentTransactions).toHaveBeenCalledTimes(1);
      expect(creditCardsApi.getAllTransactions).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("advances lastTransactionUpdate after gap-triggered full sync that returned no transactions", async () => {
    jest.useFakeTimers();
    const now = new Date("2026-04-29T12:00:00Z");
    jest.setSystemTime(now);

    try {
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      await syncCreditCardTransactions([
        {
          id: "card-gap-empty",
          creditCardAccountId: "card-gap-empty",
          consentId: "consent-gap-empty",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-09T00:00:00Z"),
          userId: "user-gap-empty",
          billIds: [],
        },
      ]);

      // lastTransactionUpdate must have been advanced to today - freshnessDays (Apr 23)
      // so the gap doesn't re-trigger on the next run.
      expect(prisma.creditCard.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            lastTransactionUpdate: expect.any(Date),
          }),
        })
      );
      const updateCall = prisma.creditCard.update.mock.calls[0][0];
      const advancedDate: Date = updateCall.data.lastTransactionUpdate;
      // Should be approximately Apr 23 (today - 6 days)
      expect(advancedDate.toISOString().slice(0, 10)).toBe("2026-04-23");
    } finally {
      jest.useRealTimers();
    }
  });

  it("records full mode in the returned modes map when gap detection triggers full sync", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-29T12:00:00Z"));

    try {
      creditCardsApi.getAllTransactions.mockResolvedValueOnce({
        data: [],
        links: {},
      });

      const result = await syncCreditCardTransactions([
        {
          id: "card-mode-check",
          creditCardAccountId: "card-mode-check",
          consentId: "consent-mode-check",
          lastTransactionSync: new Date("2026-04-28T00:00:00Z"),
          lastTransactionUpdate: new Date("2026-04-09T00:00:00Z"),
          userId: "user-mode-check",
          billIds: [],
        },
      ]);

      expect(result.modes["card-mode-check"]).toBe("full");
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("#912 credit card internal identity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(
      async (
        operations:
          | Array<Promise<unknown>>
          | ((tx: typeof prisma) => Promise<unknown> | unknown)
      ) => {
        if (typeof operations === "function") {
          return operations(prisma);
        }
        return Promise.all(operations);
      }
    );
    prisma.resource.findMany.mockResolvedValue([]);
    prisma.creditCard.findMany.mockResolvedValue([]);
    prisma.paymentMethod.upsert.mockResolvedValue({
      id: "pm-row-1",
      identificationNumber: "pm-1",
      isMultipleCreditCard: false,
    });
    prisma.paymentMethod.deleteMany.mockResolvedValue({ count: 0 });
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
  });

  it("syncCreditCardDetailsForUser carries internal card id through the credit-card workset and payment methods", async () => {
    prisma.resource.findMany.mockResolvedValueOnce([
      {
        consentId: "consent-card-912",
        resourceId: "external-card-912",
        type: "CREDIT_CARD_ACCOUNT",
        status: "AVAILABLE",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 912",
      productType: "CREDITO",
      productAdditionalInfo: null,
      creditCardNetwork: "VISA",
      networkAdditionalInfo: null,
      paymentMethod: [
        { identificationNumber: "pm-1", isMultipleCreditCard: false },
      ],
    });
    prisma.creditCard.upsert.mockResolvedValueOnce({
      id: "internal-card-912",
      creditCardAccountId: "external-card-912",
      consentId: "consent-card-912",
      brandId: "consent-card-912",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-912",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-card-912",
          brandId: "consent-card-912",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-912"
    );

    expect(result.creditCards).toEqual([
      expect.objectContaining({
        id: "internal-card-912",
        creditCardAccountId: "external-card-912",
      }),
    ]);
    expect(prisma.paymentMethod.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_identificationNumber: {
            creditCardId: "internal-card-912",
            identificationNumber: "pm-1",
          },
        },
        create: expect.objectContaining({ creditCardId: "internal-card-912" }),
      })
    );
  });

  it("syncCreditCardBills and limits key rows by internal creditCardId", async () => {
    const card = {
      id: "internal-card-912",
      creditCardAccountId: "external-card-912",
      consentId: "consent-card-912",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-912",
      billIds: [],
    };
    creditCardsApi.getBills.mockResolvedValueOnce([
      {
        billId: "provider-bill-1",
        dueDate: "2026-04-10",
        billTotalAmount: { amount: "100.00", currency: "BRL" },
        billMinimumAmount: { amount: "20.00", currency: "BRL" },
        isInstalment: false,
      },
    ]);
    creditCardsApi.getLimits.mockResolvedValueOnce([
      {
        identificationNumber: "limit-1",
        creditLineLimitType: "LIMITE_CREDITO_TOTAL",
        consolidationType: "CONSOLIDADO",
        lineName: "CREDITO_A_VISTA",
        lineNameAdditionalInfo: null,
        isLimitFlexible: false,
        limitAmount: { amount: "1000.00", currency: "BRL" },
        usedAmount: { amount: "100.00", currency: "BRL" },
        availableAmount: { amount: "900.00", currency: "BRL" },
      },
    ]);

    await syncCreditCardBills([card]);
    await syncCreditCardLimits(
      [card],
      [
        {
          consentId: "consent-card-912",
          brandId: "consent-card-912",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_LIMITS_READ",
          ],
        },
      ]
    );

    expect(prisma.creditCardBill.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_billId: {
            creditCardId: "internal-card-912",
            billId: "provider-bill-1",
          },
        },
        create: expect.objectContaining({ creditCardId: "internal-card-912" }),
      })
    );
    expect(prisma.creditCardLimits.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_identificationNumber: {
            creditCardId: "internal-card-912",
            identificationNumber: "limit-1",
          },
        },
        create: expect.objectContaining({ creditCardId: "internal-card-912" }),
      })
    );
  });

  it("syncCreditCardTransactions scopes duplicate provider transactionId by internal creditCardId", async () => {
    creditCardsApi.getAllTransactions
      .mockResolvedValueOnce({
        data: [minimalCreditCardTx("shared-provider-tx")],
        links: {},
      })
      .mockResolvedValueOnce({
        data: [minimalCreditCardTx("shared-provider-tx")],
        links: {},
      });

    const result = await syncCreditCardTransactions(
      [
        {
          id: "internal-card-a",
          creditCardAccountId: "provider-card-a",
          consentId: "consent-a",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-a",
          billIds: [],
        },
        {
          id: "internal-card-b",
          creditCardAccountId: "provider-card-b",
          consentId: "consent-b",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-b",
          billIds: [],
        },
      ],
      { freshnessDays: 6 }
    );

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          creditCardId: "internal-card-a",
          transactionId: "shared-provider-tx",
        }),
      })
    );
    expect(prisma.creditCardTransaction.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          creditCardId: "internal-card-b",
          transactionId: "shared-provider-tx",
        }),
      })
    );
  });
});
