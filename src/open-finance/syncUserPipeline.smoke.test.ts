import { syncUserPipeline } from "./syncUserPipeline";
import { SyncTrigger, SyncJobStatus } from "@prisma/client";

jest.mock("@/lib/prisma", () => {
  const syncJob = { update: jest.fn(), findUnique: jest.fn() };
  const user = { findUnique: jest.fn() };
  const userAccountAccess = { findMany: jest.fn() };
  const creditCard = { findMany: jest.fn() };
  const resource = { findMany: jest.fn() };
  const unifiedTransactions = { count: jest.fn() };
  return {
    prisma: {
      syncJob,
      user,
      userAccountAccess,
      creditCard,
      resource,
      unifiedTransactions,
    },
  };
});
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  setTag: jest.fn(),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

jest.mock("@/open-finance/sync-steps", () => ({
  syncConsentsForUser: jest.fn().mockResolvedValue({
    consents: [{ consentId: "consent-1", status: "AUTHORISED" }],
    synced: 1,
  }),
  syncAccountDetailsForUser: jest.fn().mockResolvedValue({
    accounts: [],
    synced: 0,
    skippedFresh: 0,
    rejectedConsentIds: [],
  }),
  syncAccountBalances: jest.fn().mockResolvedValue({ synced: 0, failed: 0 }),
  syncAccountTransactions: jest
    .fn()
    .mockResolvedValue({ synced: 0, modes: {}, observedMode: null }),
  syncCreditCardDetailsForUser: jest.fn().mockResolvedValue({
    creditCards: [],
    synced: 0,
    skippedFresh: 0,
    rejectedConsentIds: [],
  }),
  syncCreditCardBills: jest
    .fn()
    .mockResolvedValue({ synced: 0, newBillIdsByCard: new Map() }),
  reconcileCreditCardBillTransactions: jest
    .fn()
    .mockResolvedValue({ reconciledBillIds: 0, reconciledBillPlaceholders: 0 }),
  syncCreditCardLimits: jest.fn().mockResolvedValue({ synced: 0, failed: 0 }),
  syncCreditCardTransactions: jest
    .fn()
    .mockResolvedValue({ synced: 0, modes: {}, fallbacks: {} }),
  syncResourcesInventoryForConsents: jest.fn().mockResolvedValue({
    byConsent: new Map(),
    resourcesSynced: 0,
    resourcesAvailableAccounts: 0,
    resourcesAvailableCards: 0,
    resourcesUnavailable: 0,
    hadRefreshFailures: false,
    refreshFailedConsentIds: [],
    reauthorizationRequiredConsentIds: [],
  }),
  buildAvailableResourceKeySet: jest.fn().mockReturnValue(new Set()),
}));
const {
  syncConsentsForUser,
  syncResourcesInventoryForConsents,
  syncAccountDetailsForUser,
  syncAccountTransactions,
  syncCreditCardDetailsForUser,
  syncCreditCardBills,
} = jest.requireMock("@/open-finance/sync-steps");

jest.mock("@/lib/sync-new-unified-transactions", () => ({
  syncNewUnifiedTransactionsWithoutCategories: jest.fn().mockResolvedValue({}),
}));

jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn().mockResolvedValue(undefined) },
}));
const { inngest } = jest.requireMock("@/inngest/client");

describe("syncUserPipeline (smoke)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.syncJob.update.mockResolvedValue({});
    prisma.syncJob.findUnique.mockResolvedValue({ meta: {} });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      cpf: "123.456.789-00",
    });
    prisma.userAccountAccess.findMany.mockResolvedValue([]);
    prisma.creditCard.findMany.mockResolvedValue([]);
    prisma.resource.findMany.mockResolvedValue([]);
    prisma.unifiedTransactions.count.mockResolvedValue(0);
    inngest.send.mockResolvedValue(undefined);
  });

  it("updates job to RUNNING when syncJob exists and completes successfully", async () => {
    await expect(
      syncUserPipeline({
        jobId: "job-1",
        userId: "user-1",
        trigger: SyncTrigger.CRON,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-1" },
        data: expect.objectContaining({ status: SyncJobStatus.RUNNING }),
      })
    );
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "transaction/categorize.requested",
        data: expect.objectContaining({
          userId: "user-1",
          jobId: "job-1",
          syncRunId: expect.any(String),
        }),
      })
    );
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-1" },
        data: expect.objectContaining({ status: SyncJobStatus.RUNNING }),
      })
    );

    expect(syncResourcesInventoryForConsents).toHaveBeenCalledTimes(1);
    expect(prisma.resource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          consent: { userId: "user-1", status: "AUTHORISED" },
        }),
      })
    );
    const stepSequence = prisma.syncJob.update.mock.calls
      .map(([call]: [{ data?: { step?: string } }]) => call.data?.step)
      .filter(Boolean);
    expect(stepSequence).toEqual(
      expect.arrayContaining(["consents", "resources", "accounts-details"])
    );
    expect(stepSequence.indexOf("resources")).toBeGreaterThan(
      stepSequence.indexOf("consents")
    );
    expect(stepSequence.indexOf("accounts-details")).toBeGreaterThan(
      stepSequence.indexOf("resources")
    );
  });

  it("writes degraded zero-resources marker when authorised consent has no usable resources", async () => {
    syncConsentsForUser.mockResolvedValueOnce({
      consents: [{ consentId: "consent-1", status: "AUTHORISED" }],
      synced: 1,
    });
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map(),
      resourcesSynced: 0,
      resourcesAvailableAccounts: 0,
      resourcesAvailableCards: 0,
      resourcesUnavailable: 0,
      hadRefreshFailures: false,
      refreshFailedConsentIds: [],
      reauthorizationRequiredConsentIds: [],
    });
    syncAccountDetailsForUser.mockResolvedValueOnce({
      accounts: [],
      synced: 0,
      skippedFresh: 0,
    });
    syncCreditCardDetailsForUser.mockResolvedValueOnce({
      creditCards: [],
      synced: 0,
      skippedFresh: 0,
    });

    await expect(
      syncUserPipeline({
        jobId: "job-zero-resources",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-zero-resources" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
            degradedAuthorisedZeroResourcesDetected: true,
            degradedAuthorisedZeroResourcesConsentsCount: 1,
            degradedAuthorisedZeroResourcesResourcesAvailableAccounts: 0,
            degradedAuthorisedZeroResourcesResourcesAvailableCards: 0,
            degradedAuthorisedZeroResourcesAccountsTotalForWork: 0,
            degradedAuthorisedZeroResourcesCreditCardsTotalForWork: 0,
            degradedAuthorisedZeroResourcesConsentIdsSample: ["consent-1"],
          }),
        }),
      })
    );
  });

  it("does not write degraded zero-resources marker when there are no AUTHORISED consents", async () => {
    syncConsentsForUser.mockResolvedValueOnce({
      consents: [{ consentId: "consent-1", status: "REJECTED" }],
      synced: 1,
    });
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map(),
      resourcesSynced: 1,
      resourcesAvailableAccounts: 0,
      resourcesAvailableCards: 1,
      resourcesUnavailable: 0,
      hadRefreshFailures: false,
      refreshFailedConsentIds: [],
      reauthorizationRequiredConsentIds: [],
    });
    syncAccountDetailsForUser.mockResolvedValueOnce({
      accounts: [],
      synced: 0,
      skippedFresh: 0,
    });
    syncCreditCardDetailsForUser.mockResolvedValueOnce({
      creditCards: [],
      synced: 0,
      skippedFresh: 0,
    });

    await expect(
      syncUserPipeline({
        jobId: "job-not-degraded",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-not-degraded" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
          }),
        }),
      })
    );
  });

  it("marks job as ERROR and stops when consents step fails", async () => {
    syncConsentsForUser.mockRejectedValueOnce(new Error("consents down"));

    await expect(
      syncUserPipeline({
        jobId: "job-3b",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).rejects.toThrow("consents down");

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-3b" },
        data: expect.objectContaining({ status: SyncJobStatus.ERROR }),
      })
    );
    expect(syncAccountDetailsForUser).not.toHaveBeenCalled();
  });

  it("sends only AUTHORISED consents to resources step when consents are mixed", async () => {
    syncConsentsForUser.mockResolvedValueOnce({
      synced: 3,
      consents: [
        {
          consentId: "consent-authorised-old",
          status: "AUTHORISED",
          statusUpdateDateTime: new Date("2025-04-10T00:00:00Z"),
        },
        {
          consentId: "consent-rejected-old",
          status: "REJECTED",
          statusUpdateDateTime: new Date("2025-04-10T00:00:00Z"),
        },
        {
          consentId: "consent-awaiting",
          status: "AWAITING_AUTHORIZATION",
          statusUpdateDateTime: new Date("2026-03-30T00:00:00Z"),
        },
      ],
    });

    await expect(
      syncUserPipeline({
        jobId: "job-mixed-consents",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(syncResourcesInventoryForConsents).toHaveBeenCalledWith(
      ["consent-authorised-old"],
      { jobId: "job-mixed-consents" }
    );
  });

  it("records step failure and continues when credit card details fail", async () => {
    syncCreditCardDetailsForUser.mockRejectedValueOnce(
      new Error("credit cards down")
    );

    await expect(
      syncUserPipeline({
        jobId: "job-4",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(Sentry.captureException).toHaveBeenCalled();
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-4" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            stepErrors: expect.objectContaining({
              "credit-cards-details": expect.any(String),
            }),
            stepStatus: expect.objectContaining({
              "credit-cards-details": "failed",
            }),
          }),
        }),
      })
    );
    expect(syncCreditCardBills).toHaveBeenCalled();
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-4" },
        data: expect.objectContaining({ status: SyncJobStatus.RUNNING }),
      })
    );
  });

  it("records mid-pipeline failure and continues when account transactions fail", async () => {
    syncAccountTransactions.mockRejectedValueOnce(
      new Error("account transactions down")
    );

    await expect(
      syncUserPipeline({
        jobId: "job-5",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(Sentry.captureException).toHaveBeenCalled();
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-5" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            stepErrors: expect.objectContaining({
              "account-transactions": expect.any(String),
            }),
            stepStatus: expect.objectContaining({
              "account-transactions": "failed",
            }),
          }),
        }),
      })
    );
    expect(syncCreditCardDetailsForUser).toHaveBeenCalled();
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-5" },
        data: expect.objectContaining({ status: SyncJobStatus.RUNNING }),
      })
    );
  });

  it("records resources failure as non-fatal and continues to account details", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map(),
      resourcesSynced: 0,
      resourcesAvailableAccounts: 0,
      resourcesAvailableCards: 0,
      resourcesUnavailable: 0,
      hadRefreshFailures: true,
      refreshFailedConsentIds: ["consent-1"],
      reauthorizationRequiredConsentIds: ["consent-1"],
    });

    await expect(
      syncUserPipeline({
        jobId: "job-5b",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-5b" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            stepErrors: expect.objectContaining({
              resources: expect.any(String),
            }),
            stepStatus: expect.objectContaining({
              resources: "failed",
            }),
          }),
        }),
      })
    );
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-5b" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            resourcesRefreshFailedCount: 1,
            resourcesReauthorizationRequiredCount: 1,
            resourcesRefreshFailedConsentIdsSample: ["consent-1"],
          }),
        }),
      })
    );
    expect(syncAccountDetailsForUser).toHaveBeenCalled();
    expect(syncCreditCardBills).toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalledWith(
      "AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET",
      expect.anything()
    );
    expect(Sentry.captureMessage).not.toHaveBeenCalledWith(
      "AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET",
      expect.anything()
    );
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-5b" },
        data: expect.objectContaining({ status: SyncJobStatus.RUNNING }),
      })
    );
    warnSpy.mockRestore();
  });

  it("persists non-zero resource metadata when authorised consent has available resources", async () => {
    syncConsentsForUser.mockResolvedValueOnce({
      synced: 1,
      consents: [
        {
          consentId: "consent-authorised-old",
          status: "AUTHORISED",
          statusUpdateDateTime: new Date("2025-04-10T00:00:00Z"),
        },
      ],
    });
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map([
        [
          "consent-authorised-old",
          [
            {
              consentId: "consent-authorised-old",
              resourceId: "acc-1",
              type: "ACCOUNT",
              status: "AVAILABLE",
            },
            {
              consentId: "consent-authorised-old",
              resourceId: "card-1",
              type: "CREDIT_CARD_ACCOUNT",
              status: "AVAILABLE",
            },
          ],
        ],
      ]),
      resourcesSynced: 2,
      resourcesAvailableAccounts: 1,
      resourcesAvailableCards: 1,
      resourcesUnavailable: 0,
      hadRefreshFailures: false,
      refreshFailedConsentIds: [],
      reauthorizationRequiredConsentIds: [],
    });

    await expect(
      syncUserPipeline({
        jobId: "job-resource-meta",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-resource-meta" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            resourcesSynced: 2,
            resourcesAvailableAccounts: 1,
            resourcesAvailableCards: 1,
          }),
        }),
      })
    );
  });

  it("emits warning signal when authorised consents exist but resources workset is empty", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    syncConsentsForUser.mockResolvedValueOnce({
      synced: 1,
      consents: [
        {
          consentId: "consent-authorised-old",
          status: "AUTHORISED",
          statusUpdateDateTime: new Date("2025-04-10T00:00:00Z"),
        },
      ],
    });
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map(),
      resourcesSynced: 0,
      resourcesAvailableAccounts: 0,
      resourcesAvailableCards: 0,
      resourcesUnavailable: 0,
      hadRefreshFailures: false,
      refreshFailedConsentIds: [],
      reauthorizationRequiredConsentIds: [],
    });

    await expect(
      syncUserPipeline({
        jobId: "job-zero-workset-warning",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(warnSpy).toHaveBeenCalledWith(
      "AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET",
      expect.objectContaining({
        jobId: "job-zero-workset-warning",
        userId: "user-1",
        approvedConsentsCount: 1,
        resourcesAvailableAccounts: 0,
        resourcesAvailableCards: 0,
      })
    );
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET",
      expect.objectContaining({
        level: "warning",
      })
    );
    warnSpy.mockRestore();
  });

  it("persists details refreshed/skipped meta fields for account and credit-card steps", async () => {
    syncAccountDetailsForUser.mockResolvedValueOnce({
      accounts: [],
      synced: 2,
      failed: 0,
      skippedFresh: 3,
      rejectedConsentIds: [],
    });
    syncCreditCardDetailsForUser.mockResolvedValueOnce({
      creditCards: [],
      synced: 1,
      failed: 0,
      skippedFresh: 4,
      rejectedConsentIds: [],
    });

    await expect(
      syncUserPipeline({
        jobId: "job-meta-1",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-meta-1" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            accountsSynced: 5,
            accountsDetailsRefreshed: 2,
            accountsDetailsSkippedFresh: 3,
          }),
        }),
      })
    );

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-meta-1" },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            creditCardsSynced: 5,
            creditCardsDetailsRefreshed: 1,
            creditCardsDetailsSkippedFresh: 4,
          }),
        }),
      })
    );
  });

  it("filters consents rejected during account details before credit-card details step", async () => {
    syncConsentsForUser.mockResolvedValueOnce({
      consents: [
        { consentId: "consent-1", status: "AUTHORISED" },
        { consentId: "consent-2", status: "AUTHORISED" },
      ],
      synced: 2,
    });
    syncAccountDetailsForUser.mockResolvedValueOnce({
      accounts: [],
      synced: 0,
      failed: 1,
      skippedFresh: 0,
      rejectedConsentIds: ["consent-1"],
    });
    syncCreditCardDetailsForUser.mockResolvedValueOnce({
      creditCards: [],
      synced: 0,
      failed: 0,
      skippedFresh: 0,
      rejectedConsentIds: [],
    });

    await expect(
      syncUserPipeline({
        jobId: "job-filter-consent",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(syncCreditCardDetailsForUser).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          consentId: "consent-2",
          status: "AUTHORISED",
        }),
      ],
      "user-1",
      expect.any(Map)
    );
  });

  it("marks job as ERROR when categorization enqueue fails", async () => {
    inngest.send.mockRejectedValueOnce(new Error("enqueue failed"));

    await expect(
      syncUserPipeline({
        jobId: "job-6",
        userId: "user-1",
        trigger: SyncTrigger.CLIENT,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-6" },
        data: expect.objectContaining({
          status: SyncJobStatus.ERROR,
          step: "categorization-enqueued",
          message: "Falha ao enfileirar categorização das transações.",
        }),
      })
    );
    expect(prisma.syncJob.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-6" },
        data: expect.objectContaining({
          message: "Categorizando transações...",
        }),
      })
    );
  });
});
