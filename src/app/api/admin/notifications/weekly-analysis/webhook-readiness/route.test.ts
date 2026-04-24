/** @jest-environment node */

import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { requireAdmin } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { checkMetaWebhookSubscriptionReadiness } from "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness";
import { GET } from "./route";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    notificationInteractionReceipt: {
      findFirst: jest.fn(),
    },
  },
}));

jest.mock(
  "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness",
  () => ({
    checkMetaWebhookSubscriptionReadiness: jest.fn(),
  })
);

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

const mockedRequireAdmin = requireAdmin as jest.MockedFunction<
  typeof requireAdmin
>;
const mockedCheckMetaWebhookSubscriptionReadiness =
  checkMetaWebhookSubscriptionReadiness as jest.MockedFunction<
    typeof checkMetaWebhookSubscriptionReadiness
  >;
const mockedPrisma = prisma as unknown as {
  notificationInteractionReceipt: {
    findFirst: jest.Mock;
  };
};
const mockedCaptureException = Sentry.captureException as jest.MockedFunction<
  typeof Sentry.captureException
>;

describe("GET /api/admin/notifications/weekly-analysis/webhook-readiness", () => {
  const env = process.env as Record<string, string | undefined>;
  const originalVercelEnv = env.VERCEL_ENV;
  const originalMetaEnv = {
    WHATSAPP_META_API_BASE_URL: env.WHATSAPP_META_API_BASE_URL,
    WHATSAPP_META_API_VERSION: env.WHATSAPP_META_API_VERSION,
    WHATSAPP_META_PHONE_NUMBER_ID: env.WHATSAPP_META_PHONE_NUMBER_ID,
    WHATSAPP_META_WABA_ID: env.WHATSAPP_META_WABA_ID,
    WHATSAPP_META_ACCESS_TOKEN: env.WHATSAPP_META_ACCESS_TOKEN,
    WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME:
      env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME,
    WHATSAPP_META_WEBHOOK_VERIFY_TOKEN: env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN,
    WHATSAPP_META_APP_SECRET: env.WHATSAPP_META_APP_SECRET,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    env.VERCEL_ENV = "production";
    env.WHATSAPP_META_API_BASE_URL = "https://graph.facebook.com";
    env.WHATSAPP_META_API_VERSION = "v23.0";
    env.WHATSAPP_META_PHONE_NUMBER_ID = "123456789";
    env.WHATSAPP_META_WABA_ID = "987654321";
    env.WHATSAPP_META_ACCESS_TOKEN = "meta-token";
    env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME = "weekly_digest_v3";
    env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = "verify-token-123";
    env.WHATSAPP_META_APP_SECRET = "app-secret-123";
    mockedRequireAdmin.mockResolvedValue({
      admin: { id: "admin-1" },
    });
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: true,
      reasonCode: "subscription_messages_active",
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 1,
      graphTraceId: null,
    });
    mockedPrisma.notificationInteractionReceipt.findFirst.mockResolvedValue({
      receivedAt: new Date("2026-04-24T14:15:00.000Z"),
      status: "SENT",
    });
  });

  afterAll(() => {
    env.VERCEL_ENV = originalVercelEnv;
    env.WHATSAPP_META_API_BASE_URL = originalMetaEnv.WHATSAPP_META_API_BASE_URL;
    env.WHATSAPP_META_API_VERSION = originalMetaEnv.WHATSAPP_META_API_VERSION;
    env.WHATSAPP_META_PHONE_NUMBER_ID =
      originalMetaEnv.WHATSAPP_META_PHONE_NUMBER_ID;
    env.WHATSAPP_META_WABA_ID = originalMetaEnv.WHATSAPP_META_WABA_ID;
    env.WHATSAPP_META_ACCESS_TOKEN = originalMetaEnv.WHATSAPP_META_ACCESS_TOKEN;
    env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME =
      originalMetaEnv.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME;
    env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN =
      originalMetaEnv.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN;
    env.WHATSAPP_META_APP_SECRET = originalMetaEnv.WHATSAPP_META_APP_SECRET;
  });

  it("rejects request outside production", async () => {
    env.VERCEL_ENV = "preview";

    const response = (await GET()) as Response;
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRequireAdmin).toHaveBeenCalledTimes(1);
  });

  it("requires admin permissions", async () => {
    mockedRequireAdmin.mockResolvedValue({
      error: new NextResponse("Forbidden: Admin access required", {
        status: 403,
      }),
    });

    const response = (await GET()) as Response;

    expect(response.status).toBe(403);
    expect(mockedCheckMetaWebhookSubscriptionReadiness).not.toHaveBeenCalled();
  });

  it("returns webhook readiness diagnostics for admins", async () => {
    const response = (await GET()) as Response;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      correlationId: expect.any(String),
      ready: true,
      checks: {
        secrets: {
          ready: true,
          missingKeys: [],
          invalidKeys: [],
          baseUrlFormat: "valid",
          usesDefaultBaseUrl: false,
        },
        webhookSubscription: {
          ready: true,
          reasonCode: "subscription_messages_active",
          httpStatus: null,
          subscribedAppCount: 1,
          messagesSubscribedAppCount: 1,
          graphTraceId: null,
        },
        lastWebhookReceipt: {
          receivedAt: "2026-04-24T14:15:00.000Z",
          status: "SENT",
          ageHours: expect.any(Number),
        },
      },
    });
    expect(
      mockedPrisma.notificationInteractionReceipt.findFirst
    ).toHaveBeenCalledWith({
      where: {
        meta: {
          path: ["source"],
          equals: "webhook",
        },
        receivedAt: {
          gte: expect.any(Date),
        },
      },
      orderBy: {
        receivedAt: "desc",
      },
      select: {
        receivedAt: true,
        status: true,
      },
    });
  });

  it("returns null when no recent webhook receipt exists", async () => {
    mockedPrisma.notificationInteractionReceipt.findFirst.mockResolvedValue(
      null
    );

    const response = (await GET()) as Response;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.checks.lastWebhookReceipt).toBeNull();
  });

  it("returns ready=false when webhook subscription is not ready", async () => {
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "messages_field_missing",
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 0,
      graphTraceId: "trace-1",
    });

    const response = (await GET()) as Response;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ready).toBe(false);
    expect(payload.checks.webhookSubscription).toEqual({
      ready: false,
      reasonCode: "messages_field_missing",
      httpStatus: null,
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 0,
      graphTraceId: "trace-1",
    });
  });

  it("captures and returns opaque failure when diagnostics throw", async () => {
    mockedCheckMetaWebhookSubscriptionReadiness.mockRejectedValue(
      new Error("forced failure")
    );

    const response = (await GET()) as Response;
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual(
      expect.objectContaining({
        success: false,
        error: "Falha ao consultar o readiness do webhook.",
        correlationId: expect.any(String),
      })
    );
    expect(mockedCaptureException).toHaveBeenCalledTimes(1);
  });
});
