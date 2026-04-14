/** @jest-environment node */

import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
  Prisma,
} from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { GET, PATCH } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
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
    },
    $transaction: jest.fn(),
  },
}));

const mockedAuth = auth as jest.MockedFunction<typeof auth>;
const mockedGetPhoneCandidates =
  clerkPhoneSource.getPhoneCandidates as jest.MockedFunction<
    typeof clerkPhoneSource.getPhoneCandidates
  >;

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
  };
  $transaction: jest.Mock;
};

let usersById: Record<string, MockUser>;
let usersByClerkId: Record<string, MockUser>;
let consentEvents: MockConsentEvent[];
let nextUserSequence = 1;
let forceConflictOnUpdate = false;

function mockAuthUser(userId: string | null) {
  (mockedAuth as unknown as jest.Mock).mockResolvedValue({ userId });
}

function createMockUser(overrides?: Partial<MockUser>): MockUser {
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

  return user;
}

function buildUniqueConstraintError() {
  const error = Object.create(
    Prisma.PrismaClientKnownRequestError.prototype
  ) as Prisma.PrismaClientKnownRequestError & { code: string };

  error.code = "P2002";

  return error;
}

beforeEach(() => {
  jest.clearAllMocks();
  usersById = {};
  usersByClerkId = {};
  consentEvents = [];
  nextUserSequence = 1;
  forceConflictOnUpdate = false;

  mockedPrisma.user.findUnique.mockImplementation(
    async ({ where }: { where: { clerkId?: string; id?: string } }) => {
      if (where.clerkId) {
        return usersByClerkId[where.clerkId] ?? null;
      }

      if (where.id) {
        return usersById[where.id] ?? null;
      }

      return null;
    }
  );

  mockedPrisma.user.update.mockImplementation(
    async ({
      where,
      data,
    }: {
      where: { id: string };
      data: Partial<MockUser>;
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

      return updatedUser;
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

  mockedPrisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mockedPrisma) => Promise<unknown>) =>
      callback(mockedPrisma)
  );
});

describe("/api/settings/notifications", () => {
  it("GET returns Clerk detected phone, no fallback, toggle enabled", async () => {
    const user = createMockUser();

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
    expect(payload.detectedPhone).toEqual({
      e164: "+5511999991111",
      display: "+5511999991111",
    });
    expect(payload.fallbackPhone).toEqual({
      e164: null,
      display: null,
    });
    expect(payload.effectivePhone).toEqual({
      e164: "+5511999991111",
      display: "+5511999991111",
      source: "CLERK",
    });
    expect(payload.hasValidPhone).toBe(true);
    expect(payload.toggleDisabledReason).toBeNull();
  });

  it("GET does not persist Clerk phone materialization writes", async () => {
    const user = createMockUser({
      phone: null,
      phoneSource: null,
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

    expect(response.status).toBe(200);
    expect(mockedPrisma.user.update).not.toHaveBeenCalled();
    expect(usersById[user.id]?.phone).toBeNull();
    expect(usersById[user.id]?.phoneSource).toBeNull();
  });

  it("GET keeps persisted USER_INPUT fallback without writes", async () => {
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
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
    expect(mockedPrisma.user.update).not.toHaveBeenCalled();
    expect(payload.fallbackPhone).toEqual({
      e164: "+5511988887777",
      display: "+5511988887777",
    });
  });

  it("GET returns fallback phone when Clerk is missing or invalid", async () => {
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
    });

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [{ rawPhone: "123", source: "phone_numbers" }],
    });

    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.detectedPhone).toEqual({
      e164: null,
      display: null,
    });
    expect(payload.fallbackPhone).toEqual({
      e164: "+5511988887777",
      display: "+5511988887777",
    });
    expect(payload.effectivePhone).toEqual({
      e164: "+5511988887777",
      display: "+5511988887777",
      source: "USER_INPUT",
    });
  });

  it("GET returns no valid phone and disabled reason when neither source is valid", async () => {
    const user = createMockUser();

    mockAuthUser(user.clerkId);
    mockedGetPhoneCandidates.mockResolvedValue({
      status: "success",
      candidates: [],
    });

    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.effectivePhone).toEqual({
      e164: null,
      display: null,
      source: null,
    });
    expect(payload.hasValidPhone).toBe(false);
    expect(payload.toggleDisabledReason).toBe(
      "Adicione um celular valido para receber notificacoes no WhatsApp."
    );
  });

  it("PATCH saves a valid fallback phone with explicit opt-in and returns normalized E.164", async () => {
    const user = createMockUser();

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
          fallbackPhone: "(11) 99888-7777",
          whatsappOptIn: true,
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.fallbackPhone).toEqual({
      e164: "+5511998887777",
      display: "+5511998887777",
    });
    expect(usersById[user.id]?.phone).toBe("+5511998887777");
    expect(usersById[user.id]?.phoneSource).toBe(
      NotificationContactSource.USER_INPUT
    );
  });

  it("PATCH removes the fallback phone when fallbackPhone is null", async () => {
    const user = createMockUser({
      phone: "+5511998887777",
      phoneSource: NotificationContactSource.USER_INPUT,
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
          whatsappOptIn: false,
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

  it("PATCH rejects invalid fallback phone with 400", async () => {
    const user = createMockUser();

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
          fallbackPhone: "123",
          whatsappOptIn: false,
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe("Digite um celular valido.");
  });

  it("PATCH rejects enabling WhatsApp when no valid effective phone exists", async () => {
    const user = createMockUser();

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
          whatsappOptIn: true,
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe(
      "Voce precisa de um celular valido para ativar notificacoes no WhatsApp."
    );
  });

  it("PATCH rejects fallback save without explicit opt-in when user is currently opted out", async () => {
    const user = createMockUser({
      phone: null,
      phoneSource: null,
      whatsappOptIn: false,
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
          fallbackPhone: "+5511988887777",
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe(
      "Confirme a permissao para receber notificacoes no WhatsApp."
    );
    expect(consentEvents).toHaveLength(0);
  });

  it("PATCH rejects explicit opt-out when fallback phone is provided", async () => {
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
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
          fallbackPhone: user.phone,
          whatsappOptIn: false,
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe(
      "Confirme a permissao para receber notificacoes no WhatsApp."
    );
    expect(consentEvents).toHaveLength(0);
  });

  it("PATCH creates OPT_IN consent event only on explicit transition to true", async () => {
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
      whatsappOptIn: false,
      whatsappOptInAt: null,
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
          fallbackPhone: user.phone,
          whatsappOptIn: true,
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]).toMatchObject({
      userId: user.id,
      channel: NotificationChannel.WHATSAPP,
      eventType: NotificationConsentEventType.OPT_IN,
      source: NotificationContactSource.USER_INPUT,
    });
  });

  it("PATCH writes OPT_OUT using CLERK when the current effective phone comes from Clerk", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      whatsappOptInAt: new Date("2026-02-01T10:00:00.000Z"),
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
          fallbackPhone: null,
          whatsappOptIn: false,
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]).toMatchObject({
      eventType: NotificationConsentEventType.OPT_OUT,
      source: NotificationContactSource.CLERK,
    });
    expect(mockedGetPhoneCandidates).toHaveBeenCalledTimes(1);
  });

  it("PATCH writes OPT_OUT using USER_INPUT when removing fallback from an opted-in user", async () => {
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
      whatsappOptIn: true,
      whatsappOptInAt: new Date("2026-02-01T10:00:00.000Z"),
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
          whatsappOptIn: false,
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(consentEvents).toHaveLength(1);
    expect(consentEvents[0]).toMatchObject({
      eventType: NotificationConsentEventType.OPT_OUT,
      source: NotificationContactSource.USER_INPUT,
    });
    expect(mockedGetPhoneCandidates).toHaveBeenCalledTimes(1);
  });

  it("PATCH skips OPT_OUT consent event when no current effective phone can be attributed", async () => {
    const user = createMockUser({
      whatsappOptIn: true,
      whatsappOptInAt: new Date("2026-02-01T10:00:00.000Z"),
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
          whatsappOptIn: false,
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(consentEvents).toHaveLength(0);
    expect(mockedGetPhoneCandidates).toHaveBeenCalledTimes(1);
  });

  it("PATCH preserves whatsappOptInAt when editing fallback while opt-in already stays true", async () => {
    const originalOptInAt = new Date("2026-02-01T10:00:00.000Z");
    const user = createMockUser({
      phone: "+5511988887777",
      phoneSource: NotificationContactSource.USER_INPUT,
      whatsappOptIn: true,
      whatsappOptInAt: originalOptInAt,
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
          whatsappOptIn: true,
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(usersById[user.id]?.whatsappOptInAt?.toISOString()).toBe(
      originalOptInAt.toISOString()
    );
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
          whatsappOptIn: true,
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toBe("Dados invalidos.");
  });
});
