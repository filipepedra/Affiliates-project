/** @jest-environment node */

import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
} from "@prisma/client";
import { captureServerAnalyticsEvent } from "@/lib/posthog";
import * as weeklySnapshot from "@/lib/notifications/weekly-snapshot";
import type {
  NotificationDeliverySenderPort,
  NotificationRunInput,
  NotificationRuntimeOutcome,
  NotificationsEngineRunResult,
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "@/lib/notifications";
import {
  fetchWeeklyDigestAudienceUsers,
  prefilterWeeklyDigestSchedulerAudience,
  type WeeklyDigestSchedulerAudiencePrefilterResult,
  type WeeklyDigestSchedulerAudienceUser,
} from "@/lib/notifications/scheduler/weekly-digest-audience";
import {
  computeLastClosedWeeklyDigestPeriod,
  createWeeklyDigestRuntimeDeps,
  createSimulatedWeeklyDigestSender,
  runWeeklyDigestScheduler,
} from "../weekly-digest-scheduler";
import type { WeeklyDigestFreshnessInput } from "@/lib/notifications";

jest.mock("@/lib/posthog", () => ({
  captureServerAnalyticsEvent: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async () => ({
        userAccountAccesses: [
          {
            account: {
              lastTransactionSync: new Date("2026-03-08T04:00:00.000Z"),
            },
          },
        ],
        creditCards: [],
      })),
    },
  },
}));

jest.mock("@/lib/notifications/weekly-snapshot", () => {
  const actual = jest.requireActual("@/lib/notifications/weekly-snapshot");

  return {
    ...actual,
    buildWeeklySnapshot: jest.fn(),
  };
});

jest.mock(
  "libphonenumber-js/min",
  () => ({
    parsePhoneNumberFromString: jest.fn(
      (raw: string, defaultCountry?: string) => {
        const trimmed = raw.trim();
        const normalized =
          trimmed.startsWith("+") || !defaultCountry
            ? trimmed
            : `+55${trimmed}`;

        if (/^\+55\d{11}$/.test(normalized)) {
          return {
            isValid: () => true,
            number: normalized,
          };
        }

        return null;
      }
    ),
  }),
  { virtual: true }
);

jest.mock(
  "@/lib/notifications/adapters/prisma/notification-policy-history",
  () => ({
    createPrismaNotificationPolicyHistory: jest.fn(() => ({})),
  })
);

jest.mock(
  "@/lib/notifications/adapters/prisma/notification-run-repository",
  () => ({
    createPrismaNotificationRunRepository: jest.fn(() => ({})),
  })
);

jest.mock(
  "@/lib/notifications/adapters/prisma/notification-delivery-repository",
  () => ({
    createPrismaNotificationDeliveryRepository: jest.fn(() => ({})),
  })
);

function buildRunRecord(input: NotificationRunInput): PersistedNotificationRun {
  return {
    id: `run:${input.userId}:${input.idempotency.runId}`,
    userId: input.userId,
    status: "COMPLETED",
    triggerSource: input.trigger,
    notificationType: "weekly_digest",
    periodKey: input.idempotency.periodKey,
    dedupeKey: input.idempotency.idempotencyKey,
    meta: {},
    error: null,
    startedAt: null,
    finishedAt: null,
    createdAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
    updatedAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
  };
}

function buildDeliveryRecord(
  input: NotificationRunInput
): PersistedNotificationDelivery {
  return {
    id: `delivery:${input.userId}:${input.idempotency.runId}`,
    notificationRunId: `run:${input.userId}:${input.idempotency.runId}`,
    userId: input.userId,
    channel: "WHATSAPP",
    status: "PENDING",
    dedupeKey: `weekly_digest:whatsapp:${input.userId}:${input.idempotency.periodKey}`,
    periodKey: input.idempotency.periodKey,
    destination: "+5511999999999",
    attemptCount: 0,
    providerMessageId: null,
    error: null,
    meta: {},
    queuedAt: null,
    sentAt: null,
    failedAt: null,
    createdAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
    updatedAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
  };
}

function buildEngineResult(
  input: NotificationRunInput,
  outcome: NotificationRuntimeOutcome
): NotificationsEngineRunResult {
  return {
    notificationKind: "weekly_digest",
    outcome,
    run: buildRunRecord(input),
    delivery: null,
    snapshot: null,
    candidates: [],
    selectedCandidates: [],
    payloads: [],
    skipReasonCodes: outcome === "skipped" ? ["TEST_SKIP"] : [],
  };
}

function createSilentLogger() {
  return {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
}

function createAudienceUser(
  id: string,
  overrides: Partial<WeeklyDigestSchedulerAudienceUser> = {}
): WeeklyDigestSchedulerAudienceUser {
  return {
    id,
    clerkId: `clerk-${id}`,
    phone: null,
    phoneSource: null,
    whatsappOptIn: true,
    ...overrides,
  };
}

function createPrefilteredAudienceResult(
  users: WeeklyDigestSchedulerAudienceUser[]
): WeeklyDigestSchedulerAudiencePrefilterResult {
  return {
    users,
    stats: {
      audienceSizeBeforePrefilter: users.length,
      audienceSizeAfterPrefilter: users.length,
      materializedPhoneCount: 0,
      excludedByConsentCount: 0,
      excludedByContactCount: 0,
    },
    resolvedPhonesByUserId: {},
  };
}

function createAudiencePrismaClient(params?: {
  intentionalOptOutUserIds?: string[];
}) {
  const intentionalOptOutUserIds = new Set(
    params?.intentionalOptOutUserIds ?? []
  );
  const userUpdate = jest.fn(async ({ where, data }) => ({
    id: where.id,
    clerkId: `clerk-${where.id}`,
    phone: data.phone ?? null,
    phoneSource: data.phoneSource ?? null,
    whatsappOptIn: data.whatsappOptIn ?? false,
  }));
  const notificationPreferenceUpsert = jest.fn();
  const notificationConsentEventCreate = jest.fn();
  const notificationConsentEventCount = jest.fn(async ({ where }) =>
    intentionalOptOutUserIds.has(where.userId) &&
    where.channel === NotificationChannel.WHATSAPP &&
    where.eventType === NotificationConsentEventType.OPT_OUT
      ? 1
      : 0
  );
  const client: {
    user: {
      findMany: jest.Mock;
      update: jest.Mock;
    };
    notificationPreference: {
      upsert: jest.Mock;
    };
    notificationConsentEvent: {
      count: jest.Mock;
      create: jest.Mock;
    };
    $transaction: jest.Mock;
  } = {
    user: {
      findMany: jest.fn(),
      update: userUpdate,
    },
    notificationPreference: {
      upsert: notificationPreferenceUpsert,
    },
    notificationConsentEvent: {
      count: notificationConsentEventCount,
      create: notificationConsentEventCreate,
    },
    $transaction: jest.fn(),
  };
  client.$transaction.mockImplementation(async callback => callback(client));

  return {
    client,
    userUpdate,
    notificationPreferenceUpsert,
    notificationConsentEventCreate,
    notificationConsentEventCount,
  };
}

function passthroughPrepareAudience(params: {
  audienceUsers: WeeklyDigestSchedulerAudienceUser[];
}): Promise<WeeklyDigestSchedulerAudiencePrefilterResult> {
  return Promise.resolve(createPrefilteredAudienceResult(params.audienceUsers));
}

function buildFreshnessInput(params?: {
  accounts?: Array<Date | null>;
  creditCards?: Array<Date | null>;
}): WeeklyDigestFreshnessInput {
  return {
    accounts:
      params?.accounts?.map(lastTransactionSync => ({ lastTransactionSync })) ??
      [],
    creditCards:
      params?.creditCards?.map(lastTransactionSync => ({
        lastTransactionSync,
      })) ?? [],
  };
}

describe("weekly-digest-scheduler", () => {
  it("computes last closed Monday-Sunday period in Sao_Paulo", () => {
    const period = computeLastClosedWeeklyDigestPeriod(
      new Date("2026-03-09T04:00:00.000Z")
    );

    expect(period).toEqual(
      expect.objectContaining({
        weekDefinition: "monday_to_sunday",
        timezone: "America/Sao_Paulo",
        weekRef: "2026-03-02",
        startAt: "2026-03-02T00:00:00.000-03:00",
        endAt: "2026-03-08T23:59:59.999-03:00",
      })
    );
  });

  it("computes ISO periodKey correctly", () => {
    const period = computeLastClosedWeeklyDigestPeriod(
      new Date("2026-03-09T04:00:00.000Z")
    );

    expect(period.periodKey).toBe("2026-W10");
  });

  it("audience query selects users for persisted and Clerk-backed eligibility checks", async () => {
    const firstPage = Array.from({ length: 500 }, (_, index) => ({
      id: `user-${index + 1}`,
      clerkId: `clerk-${index + 1}`,
      phone: index % 2 === 0 ? null : "+5511999999999",
      phoneSource:
        index % 2 === 0 ? null : NotificationContactSource.USER_INPUT,
      whatsappOptIn: index % 2 === 0,
    }));
    const secondPage = [
      {
        id: "user-501",
        clerkId: "clerk-501",
        phone: "+5511888888888",
        phoneSource: NotificationContactSource.USER_INPUT,
        whatsappOptIn: true,
      },
    ];
    const findMany = jest
      .fn()
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce(secondPage);

    const result = await fetchWeeklyDigestAudienceUsers({
      prismaClient: {
        user: {
          findMany,
        },
      } as never,
    });

    expect(findMany).toHaveBeenNthCalledWith(1, {
      select: {
        id: true,
        clerkId: true,
        phone: true,
        phoneSource: true,
        whatsappOptIn: true,
      },
      orderBy: {
        id: "asc",
      },
      take: 500,
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      select: {
        id: true,
        clerkId: true,
        phone: true,
        phoneSource: true,
        whatsappOptIn: true,
      },
      orderBy: {
        id: "asc",
      },
      take: 500,
      cursor: {
        id: "user-500",
      },
      skip: 1,
    });
    expect(result).toEqual([...firstPage, ...secondPage]);
  });

  it("materializes a valid Clerk phone before the scheduler runtime runs", async () => {
    const prismaMock = createAudiencePrismaClient();
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockResolvedValue({
        status: "success",
        candidates: [
          {
            rawPhone: "11999999999",
            source: "primary_phone_number",
          },
        ],
      }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-1",
          clerkId: "clerk-1",
          phone: null,
          phoneSource: null,
          whatsappOptIn: true,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(prismaMock.notificationPreferenceUpsert).not.toHaveBeenCalled();
    expect(prismaMock.userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          phone: "+5511999999999",
          phoneSource: NotificationContactSource.CLERK,
        },
      })
    );
    expect(result.users).toEqual([
      expect.objectContaining({
        id: "user-1",
        phone: "+5511999999999",
        phoneSource: NotificationContactSource.CLERK,
      }),
    ]);
    expect(result.stats).toEqual(
      expect.objectContaining({
        audienceSizeBeforePrefilter: 1,
        audienceSizeAfterPrefilter: 1,
        materializedPhoneCount: 1,
        excludedByConsentCount: 0,
        excludedByContactCount: 0,
      })
    );
  });

  it("auto opts in a user with valid Clerk phone and no prior opt-out", async () => {
    const prismaMock = createAudiencePrismaClient();
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockResolvedValue({
        status: "success",
        candidates: [
          {
            rawPhone: "11999999999",
            source: "primary_phone_number",
          },
        ],
      }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-1",
          clerkId: "clerk-1",
          phone: null,
          phoneSource: null,
          whatsappOptIn: false,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(result.users).toEqual([
      expect.objectContaining({
        id: "user-1",
        phone: "+5511999999999",
        phoneSource: NotificationContactSource.CLERK,
        whatsappOptIn: true,
      }),
    ]);
    expect(prismaMock.notificationPreferenceUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          notificationKind: "weekly_digest",
          enabled: true,
        }),
        update: {
          enabled: true,
        },
      })
    );
    expect(prismaMock.notificationConsentEventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        channel: NotificationChannel.WHATSAPP,
        eventType: NotificationConsentEventType.OPT_IN,
        source: NotificationContactSource.CLERK,
      }),
    });
  });

  it("excludes Clerk auto opt-in candidates with prior explicit opt-out", async () => {
    const prismaMock = createAudiencePrismaClient({
      intentionalOptOutUserIds: ["user-1"],
    });
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockResolvedValue({
        status: "success",
        candidates: [
          {
            rawPhone: "11999999999",
            source: "primary_phone_number",
          },
        ],
      }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-1",
          clerkId: "clerk-1",
          phone: null,
          phoneSource: null,
          whatsappOptIn: false,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(result.users).toEqual([]);
    expect(result.stats.excludedByConsentCount).toBe(1);
    expect(prismaMock.notificationPreferenceUpsert).not.toHaveBeenCalled();
    expect(prismaMock.userUpdate).not.toHaveBeenCalled();
    expect(prismaMock.notificationConsentEventCreate).not.toHaveBeenCalled();
  });

  it("auto opts in a user with persisted phone and writes preference plus audit", async () => {
    const prismaMock = createAudiencePrismaClient();
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockResolvedValue({
        status: "success",
        candidates: [],
      }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-1",
          clerkId: "clerk-1",
          phone: "+5511998887777",
          phoneSource: NotificationContactSource.USER_INPUT,
          whatsappOptIn: false,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(result.users).toEqual([
      expect.objectContaining({
        id: "user-1",
        whatsappOptIn: true,
      }),
    ]);
    expect(prismaMock.userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "user-1",
        },
        data: expect.objectContaining({
          whatsappOptIn: true,
        }),
      })
    );
    expect(prismaMock.notificationPreferenceUpsert).toHaveBeenCalled();
    expect(prismaMock.notificationConsentEventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: NotificationConsentEventType.OPT_IN,
        source: NotificationContactSource.USER_INPUT,
      }),
    });
  });

  it("resolves multiple materialized Clerk phones", async () => {
    const prismaMock = createAudiencePrismaClient();
    const clerkPhoneSource = {
      getPhoneCandidates: jest
        .fn()
        .mockResolvedValueOnce({
          status: "success",
          candidates: [
            {
              rawPhone: "11999999999",
              source: "primary_phone_number",
            },
          ],
        })
        .mockResolvedValueOnce({
          status: "success",
          candidates: [
            {
              rawPhone: "11888888888",
              source: "primary_phone_number",
            },
          ],
        }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-1",
          clerkId: "clerk-1",
          phone: null,
          phoneSource: null,
          whatsappOptIn: true,
        },
        {
          id: "user-2",
          clerkId: "clerk-2",
          phone: null,
          phoneSource: null,
          whatsappOptIn: true,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(prismaMock.notificationPreferenceUpsert).not.toHaveBeenCalled();
    expect(result.stats.materializedPhoneCount).toBe(2);
    expect(result.users).toHaveLength(2);
  });

  it("skips Clerk persistence when the phone is already materialized", async () => {
    const prismaMock = createAudiencePrismaClient();
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockResolvedValue({
        status: "success",
        candidates: [
          {
            rawPhone: "11999999999",
            source: "primary_phone_number",
          },
        ],
      }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-1",
          clerkId: "clerk-1",
          phone: "+5511999999999",
          phoneSource: NotificationContactSource.CLERK,
          whatsappOptIn: true,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(prismaMock.userUpdate).not.toHaveBeenCalled();
    expect(result.resolvedPhonesByUserId["user-1"]).toEqual(
      expect.objectContaining({
        phoneE164: "+5511999999999",
        source: "clerk",
        status: "resolved",
      })
    );
    expect(result.stats.materializedPhoneCount).toBe(0);
  });

  it("excludes users that remain without contact after Clerk lookup", async () => {
    const prismaMock = createAudiencePrismaClient({
      intentionalOptOutUserIds: ["user-consent-off"],
    });
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockResolvedValue({
        status: "success",
        candidates: [],
      }),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-consent-off",
          clerkId: "clerk-1",
          phone: "+5511988887777",
          phoneSource: NotificationContactSource.USER_INPUT,
          whatsappOptIn: false,
        },
        {
          id: "user-no-contact",
          clerkId: "clerk-2",
          phone: null,
          phoneSource: null,
          whatsappOptIn: true,
        },
      ],
      clerkPhoneSource,
      prismaClient: prismaMock.client as never,
      concurrencyLimit: 10,
      captureException: jest.fn(),
      logger: createSilentLogger(),
    });

    expect(prismaMock.userUpdate).not.toHaveBeenCalled();
    expect(result.users).toEqual([]);
    expect(result.stats).toEqual(
      expect.objectContaining({
        audienceSizeBeforePrefilter: 2,
        audienceSizeAfterPrefilter: 0,
        materializedPhoneCount: 0,
        excludedByConsentCount: 1,
        excludedByContactCount: 1,
      })
    );
  });

  it("captures Clerk lookup failures during prefilter", async () => {
    const captureException = jest.fn();
    const logger = createSilentLogger();
    const clerkPhoneSource = {
      getPhoneCandidates: jest.fn().mockRejectedValue(new Error("Clerk down")),
    };

    const result = await prefilterWeeklyDigestSchedulerAudience({
      users: [
        {
          id: "user-error",
          clerkId: "clerk-error",
          phone: null,
          phoneSource: null,
          whatsappOptIn: true,
        },
      ],
      clerkPhoneSource,
      prismaClient: createAudiencePrismaClient().client as never,
      concurrencyLimit: 10,
      captureException,
      logger,
    });

    expect(captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({
          component: "scheduler",
          stage: "materialize_phone",
        }),
        extra: expect.objectContaining({
          userRef: expect.any(String),
        }),
      })
    );
    expect(logger.warn).toHaveBeenCalledWith(
      "[weekly-digest-scheduler] phone_materialization_failed",
      expect.objectContaining({
        component: "scheduler",
        stage: "materialize_phone",
        userRef: expect.any(String),
      })
    );
    expect(result.stats.excludedByContactCount).toBe(1);
    expect(result.users).toEqual([]);
  });

  it("processes users with concurrency 10", async () => {
    const audience = Array.from({ length: 25 }, (_, index) => `u-${index}`);
    const logger = createSilentLogger();
    const captureMessage = jest.fn();
    const captureException = jest.fn();
    const now = jest
      .fn<Date, []>()
      .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
      .mockReturnValue(new Date("2026-03-09T04:00:02.000Z"));

    let inFlight = 0;
    let maxInFlight = 0;

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise(resolve => setTimeout(resolve, 8));
        inFlight -= 1;
        return buildEngineResult(input, "skipped");
      }
    );

    const summary = await runWeeklyDigestScheduler({
      now,
      captureMessage,
      captureException,
      logger,
      fetchAudienceUsers: async () =>
        audience.map((userId, index) =>
          createAudienceUser(userId, {
            clerkId: `clerk-${index}`,
          })
        ),
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(maxInFlight).toBe(10);
    expect(summary.processed).toBe(25);
    expect(summary.failed).toBe(0);
  });

  it("runs fresh users through the runtime after freshness lookup", async () => {
    const logger = createSilentLogger();
    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> =>
        buildEngineResult(input, "skipped")
    );
    const createRuntimeDeps = jest.fn(() => ({}));

    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUsers: async () => [createAudienceUser("user-fresh")],
      prepareAudience: passthroughPrepareAudience,
      fetchUserFreshness: async () =>
        buildFreshnessInput({
          accounts: [new Date("2026-03-08T10:00:00.000Z")],
          creditCards: [],
        }),
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: createRuntimeDeps as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(runWeeklyDigestMock).toHaveBeenCalledTimes(1);
    expect(createRuntimeDeps).toHaveBeenCalledTimes(1);
    expect(summary.skipped).toBe(1);
    expect(summary.failed).toBe(0);
  });

  it("skips stale users before runtime execution", async () => {
    const logger = createSilentLogger();
    const runWeeklyDigestMock = jest.fn();
    const createRuntimeDeps = jest.fn(() => ({}));

    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUsers: async () => [createAudienceUser("user-stale")],
      prepareAudience: passthroughPrepareAudience,
      fetchUserFreshness: async () =>
        buildFreshnessInput({
          accounts: [new Date("2026-03-01T10:00:00.000Z")],
          creditCards: [],
        }),
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: createRuntimeDeps as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(runWeeklyDigestMock).not.toHaveBeenCalled();
    expect(createRuntimeDeps).toHaveBeenCalledTimes(1);
    expect(summary.processed).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(summary.failed).toBe(0);

    const staleSkipCall = logger.info.mock.calls.find(
      call => call[0] === "[weekly-digest-scheduler] user_attempt_outcome"
    );

    expect(staleSkipCall?.[1]).toEqual(
      expect.objectContaining({
        outcome: "skipped",
        skipReason: "open_finance_data_stale",
      })
    );
  });

  it("retries freshness lookups before running the runtime", async () => {
    const logger = createSilentLogger();
    const captureException = jest.fn();
    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> =>
        buildEngineResult(input, "skipped")
    );
    const createRuntimeDeps = jest.fn(() => ({}));
    const freshnessError = Object.assign(new Error("lookup failed"), {
      name: "WeeklyDigestFreshnessLookupError",
    });
    const fetchUserFreshness = jest
      .fn()
      .mockRejectedValueOnce(freshnessError)
      .mockRejectedValueOnce(freshnessError)
      .mockResolvedValue(
        buildFreshnessInput({
          accounts: [new Date("2026-03-08T10:00:00.000Z")],
          creditCards: [],
        })
      );

    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      maxAttempts: 3,
      captureMessage: jest.fn(),
      captureException,
      logger,
      fetchAudienceUsers: async () => [createAudienceUser("user-failure")],
      prepareAudience: passthroughPrepareAudience,
      fetchUserFreshness,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: createRuntimeDeps as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(fetchUserFreshness).toHaveBeenCalledTimes(3);
    expect(runWeeklyDigestMock).toHaveBeenCalledTimes(1);
    expect(createRuntimeDeps).toHaveBeenCalledTimes(1);
    expect(summary.processed).toBe(1);
    expect(summary.failed).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("captures freshness lookup failures once after exhausting retries", async () => {
    const logger = createSilentLogger();
    const captureException = jest.fn();
    const runWeeklyDigestMock = jest.fn();
    const createRuntimeDeps = jest.fn(() => ({}));
    const freshnessError = Object.assign(new Error("lookup failed"), {
      name: "WeeklyDigestFreshnessLookupError",
    });
    const fetchUserFreshness = jest
      .fn()
      .mockRejectedValueOnce(freshnessError)
      .mockRejectedValueOnce(freshnessError)
      .mockRejectedValueOnce(freshnessError);

    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      maxAttempts: 3,
      captureMessage: jest.fn(),
      captureException,
      logger,
      fetchAudienceUsers: async () => [createAudienceUser("user-failure")],
      prepareAudience: passthroughPrepareAudience,
      fetchUserFreshness,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: createRuntimeDeps as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(fetchUserFreshness).toHaveBeenCalledTimes(3);
    expect(runWeeklyDigestMock).not.toHaveBeenCalled();
    expect(createRuntimeDeps).toHaveBeenCalledTimes(1);
    expect(summary.processed).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.skipped).toBe(0);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      freshnessError,
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({
          stage: "user_terminal_failure",
        }),
      })
    );
  });

  it("retries each user up to 2 extra attempts", async () => {
    const logger = createSilentLogger();
    const now = jest
      .fn<Date, []>()
      .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
      .mockReturnValue(new Date("2026-03-09T04:00:03.000Z"));
    const seenRunIds: string[] = [];

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> => {
        seenRunIds.push(input.idempotency.runId);
        if (runWeeklyDigestMock.mock.calls.length < 3) {
          throw new Error("transient failure");
        }
        return buildEngineResult(input, "skipped");
      }
    );

    const summary = await runWeeklyDigestScheduler({
      now,
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUsers: async () => [createAudienceUser("user-retry")],
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(runWeeklyDigestMock).toHaveBeenCalledTimes(3);
    expect(summary.failed).toBe(0);
    expect(summary.processed).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(new Set(seenRunIds).size).toBe(3);
    expect(seenRunIds[0]).toContain("attempt-1");
    expect(seenRunIds[1]).toContain("attempt-2");
    expect(seenRunIds[2]).toContain("attempt-3");
  });

  it("continues batch processing after one user fails", async () => {
    const logger = createSilentLogger();
    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> => {
        if (input.userId === "user-fail") {
          throw new Error("terminal");
        }
        return buildEngineResult(input, "skipped");
      }
    );

    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      maxAttempts: 1,
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUsers: async () => [
        createAudienceUser("user-fail"),
        createAudienceUser("user-ok"),
      ],
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(summary.processed).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.skipped).toBe(1);
  });

  it("maps queued outcome to sent in batch summary", async () => {
    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUsers: async () => [createAudienceUser("user-queued")],
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: async input => buildEngineResult(input, "queued"),
    });

    expect(summary.sent).toBe(1);
    expect(summary.skipped).toBe(0);
    expect(summary.failed).toBe(0);
  });

  it("non-production uses simulated sender and persists sent outcomes", async () => {
    const sendMetaRecords: Record<string, unknown>[] = [];
    const createDeliverySender = jest.fn((mode: "real" | "simulated") => {
      if (mode === "real") {
        throw new Error("real sender must not be selected in non-production");
      }
      return createSimulatedWeeklyDigestSender({
        info: jest.fn(),
      });
    });

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput,
        deps: {
          deliverySender: NotificationDeliverySenderPort;
        }
      ): Promise<NotificationsEngineRunResult> => {
        const sendResult = await deps.deliverySender.send({
          run: buildRunRecord(input),
          delivery: buildDeliveryRecord(input),
          payloads: [],
        });

        sendMetaRecords.push(sendResult.meta ?? {});

        return buildEngineResult(
          input,
          sendResult.status === "queued" ? "queued" : "sent"
        );
      }
    );

    const summary = await runWeeklyDigestScheduler({
      vercelEnv: "preview",
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUsers: async () => [createAudienceUser("user-simulated")],
      prepareAudience: passthroughPrepareAudience,
      createDeliverySender,
      createRuntimeDeps: ({ deliverySender }) =>
        ({
          deliverySender,
        }) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(createDeliverySender).toHaveBeenCalledWith("simulated");
    expect(summary.sent).toBe(1);
    expect(sendMetaRecords[0]).toEqual(
      expect.objectContaining({
        simulated: true,
      })
    );
  });

  it("production selects real sender", async () => {
    const realSender: NotificationDeliverySenderPort = {
      send: jest.fn().mockResolvedValue({
        status: "queued",
        providerMessageId: "provider-msg-1",
      }),
    };

    const createDeliverySender = jest.fn((mode: "real" | "simulated") => {
      if (mode !== "real") {
        throw new Error("expected real sender mode in production");
      }
      return realSender;
    });

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput,
        deps: {
          deliverySender: NotificationDeliverySenderPort;
        }
      ): Promise<NotificationsEngineRunResult> => {
        const sendResult = await deps.deliverySender.send({
          run: buildRunRecord(input),
          delivery: buildDeliveryRecord(input),
          payloads: [],
        });

        return buildEngineResult(
          input,
          sendResult.status === "queued" ? "queued" : "sent"
        );
      }
    );

    const summary = await runWeeklyDigestScheduler({
      vercelEnv: "production",
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUsers: async () => [createAudienceUser("user-prod")],
      prepareAudience: passthroughPrepareAudience,
      createDeliverySender,
      createRuntimeDeps: ({ deliverySender }) =>
        ({
          deliverySender,
        }) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(createDeliverySender).toHaveBeenCalledWith("real");
    expect(summary.sent).toBe(1);
    expect(realSender.send).toHaveBeenCalledTimes(1);
  });

  it("returns correct global batch summary fields", async () => {
    const outcomesByUser: Record<string, NotificationRuntimeOutcome> = {
      "user-sent": "sent",
      "user-queued": "queued",
      "user-skipped": "skipped",
    };

    const summary = await runWeeklyDigestScheduler({
      maxAttempts: 1,
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:00.250Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUsers: async () => [
        createAudienceUser("user-sent"),
        createAudienceUser("user-queued"),
        createAudienceUser("user-skipped"),
        createAudienceUser("user-failed"),
      ],
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: async input => {
        if (input.userId === "user-failed") {
          throw new Error("terminal");
        }

        return buildEngineResult(input, outcomesByUser[input.userId]!);
      },
    });

    expect(summary).toEqual(
      expect.objectContaining({
        audienceSize: 4,
        processed: 4,
        sent: 2,
        skipped: 1,
        failed: 1,
        durationMs: 250,
      })
    );
    expect(summary.period.periodKey).toMatch(/^\d{4}-W\d{2}$/);
  });

  it("does not log runId on user attempt lifecycle logs", async () => {
    const logger = createSilentLogger();
    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> =>
        buildEngineResult(input, "skipped")
    );

    await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUsers: async () => [createAudienceUser("user-log-check")],
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    const startedCall = logger.info.mock.calls.find(
      call => call[0] === "[weekly-digest-scheduler] user_attempt_started"
    );
    const outcomeCall = logger.info.mock.calls.find(
      call => call[0] === "[weekly-digest-scheduler] user_attempt_outcome"
    );

    expect(startedCall?.[1]).toEqual(
      expect.objectContaining({
        userRef: expect.any(String),
        attempt: 1,
      })
    );
    expect(startedCall?.[1]).not.toHaveProperty("runId");
    expect(outcomeCall?.[1]).toEqual(
      expect.objectContaining({
        userRef: expect.any(String),
        outcome: "skipped",
      })
    );
    expect(outcomeCall?.[1]).not.toHaveProperty("runId");
  });

  it("emits scheduler coarse-grained analytics", async () => {
    const mockCaptureServerAnalyticsEvent =
      captureServerAnalyticsEvent as jest.MockedFunction<
        typeof captureServerAnalyticsEvent
      >;

    await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUsers: async () => [
        createAudienceUser("user-1"),
        createAudienceUser("user-2"),
      ],
      prepareAudience: passthroughPrepareAudience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: async input =>
        buildEngineResult(
          input,
          input.userId === "user-1" ? "sent" : "skipped"
        ),
    });

    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_scheduler_started",
      properties: {
        delivery_mode: "simulated",
        period_key: "2026-W10",
      },
    });
    expect(mockCaptureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_scheduler_completed",
      properties: {
        audience_size: 2,
        delivery_mode: "simulated",
        failed: 0,
        period_key: "2026-W10",
        processed: 2,
        sent: 1,
        skipped: 1,
      },
    });
  });

  it("simulated sender logs userRef without dedupeKey", async () => {
    const logger = {
      info: jest.fn(),
    };
    const sender = createSimulatedWeeklyDigestSender(logger);
    const input: NotificationRunInput = {
      userId: "user-simulated-log",
      trigger: "scheduled",
      dryRun: false,
      maxNotifications: 1,
      period: {
        kind: "calendar_week",
        startAt: "2026-03-02T00:00:00.000-03:00",
        endAt: "2026-03-08T23:59:59.999-03:00",
        weekDefinition: "monday_to_sunday",
        label: "weekly_digest:2026-W10",
      },
      idempotency: {
        runId: "weekly_digest_run:test",
        idempotencyKey: "notif:user-simulated-log:weekly_digest:2026-W10",
        periodKey: "2026-W10",
      },
    };

    await sender.send({
      run: buildRunRecord(input),
      delivery: buildDeliveryRecord(input),
      payloads: [],
    });

    expect(logger.info).toHaveBeenCalledWith(
      "[weekly-digest-scheduler] simulated_whatsapp_delivery",
      expect.objectContaining({
        userRef: expect.any(String),
        providerMessageId: expect.stringMatching(/^sim-/),
      })
    );

    const payload = logger.info.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("dedupeKey");
  });

  it("runtime snapshot builder reuses the same monday weekRef from scheduler period", async () => {
    const period = computeLastClosedWeeklyDigestPeriod(
      new Date("2026-03-09T04:00:00.000Z")
    );
    const buildWeeklySnapshotMock =
      weeklySnapshot.buildWeeklySnapshot as jest.MockedFunction<
        typeof weeklySnapshot.buildWeeklySnapshot
      >;
    buildWeeklySnapshotMock.mockResolvedValue({} as never);
    const deps = createWeeklyDigestRuntimeDeps({
      period,
      deliverySender: {
        send: jest.fn(),
      } as unknown as NotificationDeliverySenderPort,
      prismaClient: {
        notificationRun: {} as never,
        notificationDelivery: {} as never,
        user: {} as never,
      } as never,
    });

    await deps.snapshotBuilder.buildSnapshot({
      userId: "user-1",
      trigger: "scheduled",
      dryRun: false,
      maxNotifications: 1,
      period: {
        kind: "calendar_week",
        startAt: period.startAt,
        endAt: period.endAt,
        weekDefinition: "monday_to_sunday",
      },
      idempotency: {
        runId: "run-1",
        idempotencyKey: "notif:user-1:weekly_digest:2026-W10",
        periodKey: "2026-W10",
      },
    });

    expect(buildWeeklySnapshotMock).toHaveBeenCalledWith({
      userId: "user-1",
      period: {
        kind: "calendar_week",
        weekDefinition: "monday_to_sunday",
        timezone: "America/Sao_Paulo",
        weekRef: period.weekRef,
        startAt: period.startAt,
        endAt: period.endAt,
      },
    });
    buildWeeklySnapshotMock.mockReset();
  });

  it("runtime resolvePhone reuses cached scheduler resolution when provided", async () => {
    const prismaClient = {
      notificationRun: {} as never,
      notificationDelivery: {} as never,
      user: {
        findUnique: jest.fn(),
      },
    } as {
      notificationRun: never;
      notificationDelivery: never;
      user: {
        findUnique: jest.Mock;
      };
    };
    const deps = createWeeklyDigestRuntimeDeps({
      period: computeLastClosedWeeklyDigestPeriod(
        new Date("2026-03-09T04:00:00.000Z")
      ),
      deliverySender: {
        send: jest.fn(),
      } as unknown as NotificationDeliverySenderPort,
      resolvedPhoneByUserId: {
        "user-cached": {
          phoneE164: "+5511999999999",
          source: "clerk",
          status: "resolved",
          reasons: ["PHONE_RESOLVED_FROM_CLERK"],
          consentState: "opted_in",
        },
      },
      prismaClient: prismaClient as never,
    });

    const resolution = await deps.resolvePhone({ userId: "user-cached" });

    expect(prismaClient.user.findUnique).not.toHaveBeenCalled();
    expect(resolution).toEqual(
      expect.objectContaining({
        phoneE164: "+5511999999999",
        source: "clerk",
        status: "resolved",
      })
    );
  });

  it("runtime captureException strips raw user identifiers from sentry extra", () => {
    const captureException = jest.fn();
    const logger = createSilentLogger();
    const deps = createWeeklyDigestRuntimeDeps({
      period: computeLastClosedWeeklyDigestPeriod(
        new Date("2026-03-09T04:00:00.000Z")
      ),
      deliverySender: {
        send: jest.fn(),
      } as unknown as NotificationDeliverySenderPort,
      captureException,
      logger,
      prismaClient: {
        notificationRun: {} as never,
        notificationDelivery: {} as never,
        user: {} as never,
      } as never,
    });

    deps.captureException?.(new Error("runtime failure"), {
      runId: "weekly_digest_run:user-raw:2026-W10",
      userId: "user-raw",
      dedupeKey: "weekly_digest:whatsapp:user-raw:2026-W10",
      idempotencyKey: "notif:user-raw:weekly_digest:2026-W10",
      providerRequestKey: "weekly_digest:whatsapp:user-raw:2026-W10",
      stage: "test",
    });

    const sentryPayload = captureException.mock.calls[0][1] as {
      extra?: Record<string, unknown>;
    };

    expect(sentryPayload.extra).toEqual(
      expect.objectContaining({
        stage: "test",
        userRef: expect.any(String),
      })
    );
    expect(sentryPayload.extra).not.toHaveProperty("runId");
    expect(sentryPayload.extra).not.toHaveProperty("userId");
    expect(sentryPayload.extra).not.toHaveProperty("dedupeKey");
    expect(sentryPayload.extra).not.toHaveProperty("idempotencyKey");
    expect(sentryPayload.extra).not.toHaveProperty("providerRequestKey");
  });

  it("runtime log strips raw user identifiers from event payload", () => {
    const logger = createSilentLogger();
    const deps = createWeeklyDigestRuntimeDeps({
      period: computeLastClosedWeeklyDigestPeriod(
        new Date("2026-03-09T04:00:00.000Z")
      ),
      deliverySender: {
        send: jest.fn(),
      } as unknown as NotificationDeliverySenderPort,
      logger,
      prismaClient: {
        notificationRun: {} as never,
        notificationDelivery: {} as never,
        user: {} as never,
      } as never,
    });

    deps.log?.({
      event: "runtime_test",
      userId: "user-raw",
      runId: "weekly_digest_run:user-raw:2026-W10",
      dedupeKey: "weekly_digest:whatsapp:user-raw:2026-W10",
      idempotencyKey: "notif:user-raw:weekly_digest:2026-W10",
      providerRequestKey: "weekly_digest:whatsapp:user-raw:2026-W10",
    } as never);

    const runtimeLogCall = logger.info.mock.calls.find(
      call => call[0] === "[weekly-digest-runtime] event"
    );
    const payload = runtimeLogCall?.[1] as Record<string, unknown>;

    expect(payload).toEqual(
      expect.objectContaining({
        event: "runtime_test",
        userRef: expect.any(String),
      })
    );
    expect(payload).not.toHaveProperty("userId");
    expect(payload).not.toHaveProperty("runId");
    expect(payload).not.toHaveProperty("dedupeKey");
    expect(payload).not.toHaveProperty("idempotencyKey");
    expect(payload).not.toHaveProperty("providerRequestKey");
  });

  it("runtime analytics include delivery_mode", () => {
    const logger = createSilentLogger();
    const deps = createWeeklyDigestRuntimeDeps({
      period: computeLastClosedWeeklyDigestPeriod(
        new Date("2026-03-09T04:00:00.000Z")
      ),
      deliverySender: {
        send: jest.fn(),
      } as unknown as NotificationDeliverySenderPort,
      deliveryMode: "simulated",
      logger,
      prismaClient: {
        notificationRun: {} as never,
        notificationDelivery: {} as never,
        user: {} as never,
      } as never,
    });

    deps.captureAnalytics?.(
      "notifications_weekly_digest_runtime_outcome_recorded",
      {
        trigger: "scheduled",
        outcome: "skipped",
        stage: "skip_dry_run",
      }
    );

    expect(captureServerAnalyticsEvent).toHaveBeenCalledWith({
      event: "notifications_weekly_digest_runtime_outcome_recorded",
      properties: {
        delivery_mode: "simulated",
        outcome: "skipped",
        stage: "skip_dry_run",
        trigger: "scheduled",
      },
    });
  });
});
