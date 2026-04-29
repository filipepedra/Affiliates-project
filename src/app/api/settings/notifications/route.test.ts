/** @jest-environment node */

import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
  Prisma,
} from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { GET, PATCH } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.mock("@/lib/notifications/adapters/clerk/clerk-phone-source", () => ({
  clerkPhoneSource: {
    getPhoneCandidates: jest.fn(),
  },
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    notificationConsentEvent: {
      create: jest.fn(),
      count: jest.fn(),
    },
    notificationPreference: {
      upsert: jest.fn(),
    },
    $transaction: jest.fn(),
    $executeRaw: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockedAuth = auth as jest.MockedFunction<typeof auth>;
const mockedGetPhoneCandidates =
  clerkPhoneSource.getPhoneCandidates as jest.MockedFunction<
    typeof clerkPhoneSource.getPhoneCandidates
  >;

const WEEKLY_DIGEST_KIND = "weekly_digest";

type MockUser = {
  id: string;
  clerkId: string;
  email: string;
  cpf: string;
  createdAt: Date;
  updatedAt: Date;
  phone: string | null;
  phoneSource: NotificationContactSource | null;
  whatsappOptIn: boolean;
  whatsappOptInAt: Date | null;
};

type MockNotificationPreference = {
  id: string;
  userId: string;
  notificationKind: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type MockConsentEvent = {
  userId: string;
  channel: NotificationChannel;
  eventType: NotificationConsentEventType;
  source: NotificationContactSource;
  occurredAt: Date;
};

const mockedPrisma = prisma as unknown as {
  user: {
    findUnique: jest.Mock;
    update: jest.Mock;
  };
  notificationConsentEvent: {
    create: jest.Mock;
    count: jest.Mock;
  };
  notificationPreference: {
    upsert: jest.Mock;
  };
  $transaction: jest.Mock;
};

let usersById: Record<string, MockUser>;
let usersByClerkId: Record<string, MockUser>;
let preferencesByCompositeKey: Record<string, MockNotificationPreference>;
let consentEvents: MockConsentEvent[];
let nextUserSequence = 1;
let nextPreferenceSequence = 1;
let forceConflictOnUpdate = false;

function mockAuthUser(userId: string | null) {
  (mockedAuth as unknown as jest.Mock).mockResolvedValue({ userId });
}

function createPreference(userId: string, enabled: boolean) {
  const now = new Date("2026-02-01T00:00:00.000Z");
  const preference: MockNotificationPreference = {
    id: `pref_${nextPreferenceSequence++}`,
    userId,
    notificationKind: WEEKLY_DIGEST_KIND,
    enabled,
    createdAt: now,
    updatedAt: now,
  };
  preferencesByCompositeKey[`${userId}:${WEEKLY_DIGEST_KIND}`] = preference;
}

function createMockUser(
  overrides?: Partial<MockUser> & { weeklyDigestPreference?: boolean }
): MockUser {
  const sequence = nextUserSequence++;
  const user: MockUser = {
    id: `user_${sequence}`,
    clerkId: `clerk_${sequence}`,
    email: `user_${sequence}@example.com`,
    cpf: `000.000.000-${String(sequence).padStart(2, "0")}`,
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    updatedAt: new Date("2026-02-01T00:00:00.000Z"),
    phone: null,
    phoneSource: null,
    whatsappOptIn: false,
    whatsappOptInAt: null,
    ...overrides,
  };

  usersById[user.id] = user;
  usersByClerkId[user.clerkId] = user;

  if (overrides?.weeklyDigestPreference !== undefined) {
    createPreference(user.id, overrides.weeklyDigestPreference);
  }

  return user;
}

function buildKnownRequestError(
  code: string,
  message = "prisma known request error",
  meta?: Record<string, unknown>
) {
  const error = Object.create(
    Prisma.PrismaClientKnownRequestError.prototype
  ) as Prisma.PrismaClientKnownRequestError & { code: string };

  error.code = code;
  error.message = message;
  if (meta) {
    (error as Prisma.PrismaClientKnownRequestError & { meta?: unknown }).meta =
      meta;
  }

  return error;
}

function buildUniqueConstraintError() {
  return buildKnownRequestError("P2002");
}

function buildUserWithIncludes(
  user: MockUser,
  include: { notificationPreferences?: boolean } | undefined
) {
  if (!include?.notificationPreferences) {
    return user;
  }

  return {
    ...user,
    notificationPreferences: Object.values(preferencesByCompositeKey).filter(
      preference => preference.userId === user.id
    ),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  usersById = {};
  usersByClerkId = {};
  preferencesByCompositeKey = {};
  consentEvents = [];
  nextUserSequence = 1;
  nextPreferenceSequence = 1;
  forceConflictOnUpdate = false;

  mockedPrisma.user.findUnique.mockImplementation(
    async ({
      where,
      include,
    }: {
      where: { clerkId?: string; id?: string };
      include?: { notificationPreferences?: boolean };
    }) => {
      const user = where.clerkId
        ? usersByClerkId[where.clerkId]
        : where.id
          ? usersById[where.id]
          : null;

      if (!user) {
        return null;
      }

      return buildUserWithIncludes(user, include);
    }
  );

  mockedPrisma.user.update.mockImplementation(
    async ({
      where,
      data,
      include,
    }: {
      where: { id: string };
      data: Partial<MockUser>;
      include?: { notificationPreferences?: boolean };
    }) => {
      const existingUser = usersById[where.id];

      if (!existingUser) {
        throw new Error("User not found");
      }

      if (forceConflictOnUpdate) {
        throw buildUniqueConstraintError();
      }

      if (
        data.phone &&
        Object.values(usersById).some(
          user => user.id !== existingUser.id && user.phone === data.phone
        )
      ) {
        throw buildUniqueConstraintError();
      }

      const updatedUser: MockUser = {
        ...existingUser,
        ...data,
        updatedAt: new Date("2026-02-02T00:00:00.000Z"),
      };

      usersById[existingUser.id] = updatedUser;
      usersByClerkId[existingUser.clerkId] = updatedUser;

      return buildUserWithIncludes(updatedUser, include);
    }
  );

  mockedPrisma.notificationPreference.upsert.mockImplementation(
    async ({
      where,
      create,
      update,
    }: {
      where: {
        userId_notificationKind: {
          userId: string;
          notificationKind: string;
        };
      };
      create: {
        userId: string;
        notificationKind: string;
        enabled: boolean;
      };
      update: {
        enabled: boolean;
      };
    }) => {
      const key = `${where.userId_notificationKind.userId}:${where.userId_notificationKind.notificationKind}`;
      const existing = preferencesByCompositeKey[key];

      if (existing) {
        const updated: MockNotificationPreference = {
          ...existing,
          enabled: update.enabled,
          updatedAt: new Date("2026-02-02T00:00:00.000Z"),
        };
        preferencesByCompositeKey[key] = updated;
        return updated;
      }

      const created: MockNotificationPreference = {
        id: `pref_${nextPreferenceSequence++}`,
        userId: create.userId,
        notificationKind: create.notificationKind,
        enabled: create.enabled,
        createdAt: new Date("2026-02-02T00:00:00.000Z"),
        updatedAt: new Date("2026-02-02T00:00:00.000Z"),
      };
      preferencesByCompositeKey[key] = created;
      return created;
    }
  );

  mockedPrisma.notificationConsentEvent.create.mockImplementation(
    async ({ data }: { data: MockConsentEvent }) => {
      consentEvents.push(data);
      return {
        id: `event_${consentEvents.length}`,
        createdAt: data.occurredAt,
        ...data,
      };
    }
  );

  mockedPrisma.notificationConsentEvent.count.mockImplementation(
    async ({
      where,
    }: {
      where: {
        userId: string;
        channel: NotificationChannel;
        eventType: NotificationConsentEventType;
      };
    }) =>
      consentEvents.filter(
        event =>
          event.userId === where.userId &&
          event.channel === where.channel &&
          event.eventType === where.eventType
      ).length
  );

  mockedPrisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mockedPrisma) => Promise<unknown>) =>
      callback(mockedPrisma)
  );
});

describe("/api/settings/notifications", () => {
  it("GET returns channel readiness and per-notification preferences", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: true,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.channelReadiness.whatsapp).toEqual({
      channel: "WHATSAPP",
      ready: true,
      statusLabel: "pronto para ativar",
      blockingReasons: [],
    });
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
    expect(payload.notificationPreferences.weekly_digest.kind).toBe(
      WEEKLY_DIGEST_KIND
    );
  });

  it("GET falls back to legacy whatsappOptIn when preference row does not exist", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      weeklyDigestPreference: undefined,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "phone_numbers",
        },
      ],
    });

    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
  });

  it("GET falls back when NotificationPreference relation is unavailable from schema drift", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      weeklyDigestPreference: undefined,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const defaultFindUnique =
      mockedPrisma.user.findUnique.getMockImplementation();

    mockedPrisma.user.findUnique.mockImplementation(
      async ({
        include,
        ...rest
      }: {
        where: { clerkId?: string; id?: string };
        include?: { notificationPreferences?: boolean };
      }) => {
        if (include?.notificationPreferences) {
          throw buildKnownRequestError(
            "P2021",
            'The table "NotificationPreference" does not exist in the current database.',
            {
              table: "NotificationPreference",
            }
          );
        }

        if (!defaultFindUnique) {
          return null;
        }

        return defaultFindUnique({
          ...rest,
          include,
        });
      }
    );

    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tags: expect.objectContaining({
          feature: "notifications-settings",
          component: "settings-api",
          stage: "load",
          failure_class: "schema_drift",
        }),
      })
    );
  });

  it("GET falls back on P2022 relation drift and keeps weekly digest from legacy opt-in", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      weeklyDigestPreference: undefined,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const defaultFindUnique =
      mockedPrisma.user.findUnique.getMockImplementation();

    mockedPrisma.user.findUnique.mockImplementation(
      async ({
        include,
        ...rest
      }: {
        where: { clerkId?: string; id?: string };
        include?: { notificationPreferences?: boolean };
      }) => {
        if (include?.notificationPreferences) {
          throw buildKnownRequestError(
            "P2022",
            'The column "NotificationPreference_id" does not exist in the current database.',
            {
              column: "NotificationPreference_id",
            }
          );
        }

        if (!defaultFindUnique) {
          return null;
        }

        return defaultFindUnique({
          ...rest,
          include,
        });
      }
    );

    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
  });

  it("GET still reports schema drift when fallback user is missing", async () => {
    mockAuthUser("clerk_missing");
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    mockedPrisma.user.findUnique.mockImplementation(
      async ({
        include,
      }: {
        where: { clerkId?: string; id?: string };
        include?: { notificationPreferences?: boolean };
      }) => {
        if (include?.notificationPreferences) {
          throw buildKnownRequestError(
            "P2021",
            'The table "NotificationPreference" does not exist in the current database.',
            {
              table: "NotificationPreference",
            }
          );
        }

        return null;
      }
    );

    const response = await GET();

    expect(response.status).toBe(404);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "schema_drift",
        }),
      })
    );
  });

  it("GET keeps non-targeted Prisma errors classified as unknown", async () => {
    const user = createMockUser();

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    mockedPrisma.user.findUnique.mockImplementation(
      async ({
        include,
      }: {
        where: { clerkId?: string; id?: string };
        include?: { notificationPreferences?: boolean };
      }) => {
        if (include?.notificationPreferences) {
          throw buildKnownRequestError(
            "P2021",
            'The table "NotificationPreferenceHistory" does not exist in the current database.',
            {
              table: "NotificationPreferenceHistory",
            }
          );
        }

        return null;
      }
    );

    const response = await GET();

    expect(response.status).toBe(500);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tags: expect.objectContaining({
          failure_class: "unknown",
        }),
      })
    );
  });

  it("PATCH enables weekly digest with valid Clerk phone and persists preference", async () => {
    const user = createMockUser({ whatsappOptIn: false });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationPreferences: {
            weekly_digest: true,
          },
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
    expect(usersById[user.id]?.whatsappOptIn).toBe(true);
    expect(usersById[user.id]?.whatsappOptInAt).toBeInstanceOf(Date);
    expect(usersById[user.id]?.phone).toBeNull();
    expect(
      preferencesByCompositeKey[`${user.id}:${WEEKLY_DIGEST_KIND}`]?.enabled
    ).toBe(true);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]).toMatchObject({
      userId: user.id,
      channel: NotificationChannel.WHATSAPP,
      eventType: NotificationConsentEventType.OPT_IN,
      source: NotificationContactSource.CLERK,
    });
  });

  it("PATCH uses legacy fallback flow when NotificationPreference relation is unavailable", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: undefined,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const defaultFindUnique =
      mockedPrisma.user.findUnique.getMockImplementation();

    mockedPrisma.user.findUnique.mockImplementation(
      async ({
        include,
        ...rest
      }: {
        where: { clerkId?: string; id?: string };
        include?: { notificationPreferences?: boolean };
      }) => {
        if (include?.notificationPreferences) {
          throw buildKnownRequestError(
            "P2021",
            'The table "NotificationPreference" does not exist in the current database.',
            {
              table: "NotificationPreference",
            }
          );
        }

        if (!defaultFindUnique) {
          return null;
        }

        return defaultFindUnique({
          ...rest,
          include,
        });
      }
    );

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationPreferences: {
            weekly_digest: true,
          },
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
    expect(usersById[user.id]?.whatsappOptIn).toBe(true);
    expect(mockedPrisma.notificationPreference.upsert).not.toHaveBeenCalled();
  });

  it("PATCH blocks enabling weekly digest when no valid phone exists", async () => {
    const user = createMockUser({ whatsappOptIn: false });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationPreferences: {
            weekly_digest: true,
          },
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe(
      "Você precisa de um celular válido para ativar."
    );
    expect(
      preferencesByCompositeKey[`${user.id}:${WEEKLY_DIGEST_KIND}`]
    ).toBeUndefined();
  });

  it("PATCH saves manual phone and auto-enables weekly digest", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511998887777",
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.fallbackPhone).toEqual({
      e164: "+5511998887777",
      display: "+55 (11) 99888-7777",
    });
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
    expect(usersById[user.id]?.whatsappOptIn).toBe(true);
    expect(usersById[user.id]?.whatsappOptInAt).toBeInstanceOf(Date);
    expect(
      preferencesByCompositeKey[`${user.id}:${WEEKLY_DIGEST_KIND}`]?.enabled
    ).toBe(true);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]).toMatchObject({
      eventType: NotificationConsentEventType.OPT_IN,
      source: NotificationContactSource.USER_INPUT,
    });
  });

  it("PATCH auto-enables weekly digest when manual phone is saved with weekly_digest=false", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511998887777",
          notificationPreferences: {
            weekly_digest: false,
          },
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(true);
    expect(usersById[user.id]?.whatsappOptIn).toBe(true);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]?.eventType).toBe(
      NotificationConsentEventType.OPT_IN
    );
  });

  it("PATCH preserves existing opt-in when manual phone is saved", async () => {
    const originalOptInAt = new Date("2026-02-01T10:00:00.000Z");
    const user = createMockUser({
      whatsappOptIn: true,
      whatsappOptInAt: originalOptInAt,
      weeklyDigestPreference: true,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511998887777",
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(usersById[user.id]?.whatsappOptIn).toBe(true);
    expect(usersById[user.id]?.whatsappOptInAt?.toISOString()).toBe(
      originalOptInAt.toISOString()
    );
    expect(consentEvents).toHaveLength(0);
  });

  it("PATCH saves manual phone without auto opt-in after prior explicit opt-out", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: false,
    });
    consentEvents.push({
      userId: user.id,
      channel: NotificationChannel.WHATSAPP,
      eventType: NotificationConsentEventType.OPT_OUT,
      source: NotificationContactSource.USER_INPUT,
      occurredAt: new Date("2026-02-01T10:00:00.000Z"),
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511998887777",
          notificationPreferences: {
            weekly_digest: false,
          },
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.notificationPreferences.weekly_digest.enabled).toBe(false);
    expect(usersById[user.id]?.phone).toBe("+5511998887777");
    expect(usersById[user.id]?.whatsappOptIn).toBe(false);
    expect(consentEvents).toHaveLength(1);
  });

  it("PATCH rejects malformed manual phone input", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "12345",
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe("Digite um celular válido.");
    expect(usersById[user.id]?.phone).toBeNull();
  });

  it("PATCH uses manual phone as source when fallback is saved together with enable", async () => {
    const user = createMockUser({
      whatsappOptIn: false,
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511977776666",
          notificationPreferences: {
            weekly_digest: true,
          },
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.effectivePhone.source).toBe("USER_INPUT");
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]?.source).toBe(NotificationContactSource.USER_INPUT);
  });

  it("PATCH writes OPT_OUT using Clerk source when disabling from Clerk-only resolution", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      whatsappOptInAt: new Date("2026-02-01T10:00:00.000Z"),
      weeklyDigestPreference: true,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [
        {
          rawPhone: "+5511999991111",
          source: "primary_phone_number",
        },
      ],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationPreferences: {
            weekly_digest: false,
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]).toMatchObject({
      eventType: NotificationConsentEventType.OPT_OUT,
      source: NotificationContactSource.CLERK,
    });
    expect(usersById[user.id]?.whatsappOptInAt).toBeNull();
  });

  it("PATCH preserves whatsappOptInAt when preference stays enabled", async () => {
    const originalOptInAt = new Date("2026-02-01T10:00:00.000Z");
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
      whatsappOptIn: true,
      whatsappOptInAt: originalOptInAt,
      weeklyDigestPreference: true,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511977776666",
          notificationPreferences: {
            weekly_digest: true,
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(usersById[user.id]?.whatsappOptInAt?.toISOString()).toBe(
      originalOptInAt.toISOString()
    );
  });

  it("PATCH skips OPT_OUT consent event when source cannot be attributed", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      whatsappOptInAt: new Date("2026-02-01T10:00:00.000Z"),
      weeklyDigestPreference: undefined,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationPreferences: {
            weekly_digest: false,
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(consentEvents).toHaveLength(0);
    expect(usersById[user.id]?.whatsappOptIn).toBe(false);
    expect(usersById[user.id]?.whatsappOptInAt).toBeNull();
  });

  it("PATCH removes fallback phone when fallbackPhone is null", async () => {
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
      whatsappOptIn: false,
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: null,
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.fallbackPhone).toEqual({
      e164: null,
      display: null,
    });
    expect(usersById[user.id]?.phone).toBeNull();
    expect(usersById[user.id]?.phoneSource).toBeNull();
  });

  it("PATCH rejects empty payload", async () => {
    const user = createMockUser({
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe("Dados inválidos para notificações.");
  });

  it("PATCH returns generic 400 on unique phone conflict", async () => {
    createMockUser({
      id: "owner",
      clerkId: "clerk_owner",
      phone: "+5511998887777",
      phoneSource: NotificationContactSource.USER_INPUT,
    });
    const targetUser = createMockUser();

    mockAuthUser(targetUser.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511998887777",
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe("Dados inválidos.");
  });

  it("captures unexpected failures in Sentry", async () => {
    const user = createMockUser({
      weeklyDigestPreference: false,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    forceConflictOnUpdate = true;
    mockedPrisma.user.update.mockImplementationOnce(() => {
      throw new Error("unexpected failure");
    });

    const response = await PATCH(
      new Request("http://localhost/api/settings/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fallbackPhone: "+5511988887777",
        }),
      })
    );

    expect(response.status).toBe(500);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
