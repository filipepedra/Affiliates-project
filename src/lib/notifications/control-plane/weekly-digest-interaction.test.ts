/** @jest-environment node */

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    notificationInteractionReceipt: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
  },
}));

jest.mock("@/lib/notifications", () => ({
  defaultNotificationPayloadRenderer: {
    renderPayloads: jest.fn(),
  },
  generateInsightCandidates: jest.fn(),
}));

jest.mock("@/lib/notifications/delivery/whatsapp", () => ({
  createMetaCloudDeliveryAdapter: jest.fn(),
}));

jest.mock("@/lib/notifications/delivery/whatsapp/interaction-token", () => ({
  buildWeeklyDigestInteractionToken: jest.fn(),
  verifyWhatsAppWeeklyDigestInteractionToken: jest.fn(),
  WEEKLY_DIGEST_INTERACTIVE_ACTION_KEY: "open_weekly_digest",
}));

jest.mock("@/lib/notifications/weekly-snapshot", () => ({
  buildWeeklySnapshot: jest.fn(),
  getWeeklyPeriodFromWeekRef: jest.fn(),
}));

import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  defaultNotificationPayloadRenderer,
  generateInsightCandidates,
} from "@/lib/notifications";
import { createMetaCloudDeliveryAdapter } from "@/lib/notifications/delivery/whatsapp";
import { handleWeeklyDigestInteraction } from "./weekly-digest-interaction";
import {
  buildWeeklySnapshot,
  getWeeklyPeriodFromWeekRef,
} from "@/lib/notifications/weekly-snapshot";
import { verifyWhatsAppWeeklyDigestInteractionToken } from "@/lib/notifications/delivery/whatsapp/interaction-token";

const mockedPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  notificationInteractionReceipt: {
    findUnique: jest.Mock;
    create: jest.Mock;
  };
};

const mockedGenerateInsightCandidates =
  generateInsightCandidates as jest.MockedFunction<
    typeof generateInsightCandidates
  >;
const mockedRenderPayloads =
  defaultNotificationPayloadRenderer.renderPayloads as jest.MockedFunction<
    typeof defaultNotificationPayloadRenderer.renderPayloads
  >;
const mockedCreateMetaCloudDeliveryAdapter =
  createMetaCloudDeliveryAdapter as jest.MockedFunction<
    typeof createMetaCloudDeliveryAdapter
  >;
const mockedBuildWeeklySnapshot = buildWeeklySnapshot as jest.MockedFunction<
  typeof buildWeeklySnapshot
>;
const mockedGetWeeklyPeriodFromWeekRef =
  getWeeklyPeriodFromWeekRef as jest.MockedFunction<
    typeof getWeeklyPeriodFromWeekRef
  >;
const mockedVerifyToken =
  verifyWhatsAppWeeklyDigestInteractionToken as jest.MockedFunction<
    typeof verifyWhatsAppWeeklyDigestInteractionToken
  >;
beforeEach(() => {
  jest.resetAllMocks();
  mockedVerifyToken.mockReturnValue({
    ok: true,
    payload: {
      v: 1,
      uid: "user-1",
      pk: "2026-W09",
      ak: "open_weekly_digest",
      exp: Date.now() + 1000,
    },
  });
  mockedGetWeeklyPeriodFromWeekRef.mockReturnValue({
    kind: "calendar_week",
    weekDefinition: "monday_to_sunday",
    timezone: "America/Sao_Paulo",
    weekRef: "2026-W09",
    startAt: "2026-03-02T03:00:00.000Z",
    endAt: "2026-03-09T02:59:59.999Z",
  });
  mockedBuildWeeklySnapshot.mockResolvedValue({} as never);
  mockedGenerateInsightCandidates.mockResolvedValue([
    {
      id: "candidate-1",
      notificationKind: "weekly_digest",
      priority: 1,
      confidence: 1,
      eligible: true,
      suppressionReasons: [],
      tags: [],
      theme: "cashflow",
      contentBrief: {
        headlineAngle: "weekly_digest_cashflow_focus",
        suggestedHighlights: [],
      },
      evidence: [],
    },
  ] as never);
  mockedRenderPayloads.mockResolvedValue([
    {
      content: {
        title: "Resumo semanal",
        summary: "Resumo pronto",
        highlights: [{ text: "Alta de receita" }],
        locale: "pt-BR",
      },
    },
  ] as never);
  mockedCreateMetaCloudDeliveryAdapter.mockReturnValue({
    sendText: jest.fn().mockResolvedValue({ providerMessageId: "wamid-1" }),
    send: jest.fn(),
  } as never);
  mockedPrisma.user.findUnique.mockResolvedValue({
    id: "user-1",
    phone: "+5511999999999",
  });
  mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValue(
    null
  );
  mockedPrisma.notificationInteractionReceipt.create.mockResolvedValue({});
});

describe("handleWeeklyDigestInteraction", () => {
  it("returns ignored when token is invalid", async () => {
    mockedVerifyToken.mockReturnValueOnce({ ok: false, reason: "malformed" });

    await expect(
      handleWeeklyDigestInteraction({
        token: "bad",
        rawBodyHash: "hash",
        secret: "secret",
      })
    ).resolves.toEqual({ status: "ignored", reason: "malformed" });
  });

  it("returns ignored when user has no phone", async () => {
    mockedPrisma.user.findUnique.mockResolvedValueOnce({
      id: "user-1",
      phone: null,
    });

    await expect(
      handleWeeklyDigestInteraction({
        token: "signed-token",
        rawBodyHash: "hash",
        secret: "secret",
      })
    ).resolves.toEqual({ status: "ignored", reason: "missing_destination" });
  });

  it("returns deduped when receipt already exists", async () => {
    mockedPrisma.notificationInteractionReceipt.findUnique.mockResolvedValueOnce(
      {
        id: "receipt-1",
      }
    );

    await expect(
      handleWeeklyDigestInteraction({
        token: "signed-token",
        rawBodyHash: "hash",
        secret: "secret",
      })
    ).resolves.toEqual({ status: "deduped", message: "Já enviada." });
  });

  it("returns deduped when receipt create races on unique constraint", async () => {
    mockedPrisma.notificationInteractionReceipt.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.0",
      })
    );

    await expect(
      handleWeeklyDigestInteraction({
        token: "signed-token",
        rawBodyHash: "hash",
        secret: "secret",
      })
    ).resolves.toEqual({ status: "deduped", message: "Já enviada." });
  });
});
