/** @jest-environment node */

import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { requireAdmin } from "@/lib/admin/utils";
import { ingestWeeklyAnalysisInteractionPayload } from "@/lib/notifications/control-plane/weekly-analysis-interaction-ingest";
import { POST } from "./route";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.mock(
  "@/lib/notifications/control-plane/weekly-analysis-interaction-ingest",
  () => ({
    classifyWebhookFailureClass: jest.fn(() => "webhook_processing_failed"),
    ingestWeeklyAnalysisInteractionPayload: jest.fn(),
  })
);

const mockedRequireAdmin = requireAdmin as jest.MockedFunction<
  typeof requireAdmin
>;
const mockedIngest =
  ingestWeeklyAnalysisInteractionPayload as jest.MockedFunction<
    typeof ingestWeeklyAnalysisInteractionPayload
  >;
const mockedCaptureException = Sentry.captureException as jest.MockedFunction<
  typeof Sentry.captureException
>;

describe("POST /api/admin/notifications/weekly-analysis/webhook-replay", () => {
  const env = process.env as Record<string, string | undefined>;
  const originalVercelEnv = env.VERCEL_ENV;
  const originalNodeEnv = env.NODE_ENV;

  beforeEach(() => {
    jest.clearAllMocks();
    env.VERCEL_ENV = "development";
    env.NODE_ENV = "test";
  });

  afterAll(() => {
    env.VERCEL_ENV = originalVercelEnv;
    env.NODE_ENV = originalNodeEnv;
  });

  it("rejects replay in production", async () => {
    env.VERCEL_ENV = "production";

    const response = (await POST(
      new Request(
        "http://localhost/api/admin/notifications/weekly-analysis/webhook-replay",
        {
          method: "POST",
          body: JSON.stringify({ object: "whatsapp_business_account" }),
        }
      )
    )) as Response;
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRequireAdmin).not.toHaveBeenCalled();
  });

  it("rejects replay when running in NODE_ENV=production without explicit non-production allowlist", async () => {
    delete env.VERCEL_ENV;
    env.NODE_ENV = "production";

    const response = (await POST(
      new Request(
        "http://localhost/api/admin/notifications/weekly-analysis/webhook-replay",
        {
          method: "POST",
          body: JSON.stringify({ object: "whatsapp_business_account" }),
        }
      )
    )) as Response;
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRequireAdmin).not.toHaveBeenCalled();
  });

  it("requires admin", async () => {
    mockedRequireAdmin.mockResolvedValue({
      error: new NextResponse("Forbidden: Admin access required", {
        status: 403,
      }),
    });

    const response = (await POST(
      new Request(
        "http://localhost/api/admin/notifications/weekly-analysis/webhook-replay",
        {
          method: "POST",
          body: JSON.stringify({ object: "whatsapp_business_account" }),
        }
      )
    )) as Response;

    expect(response.status).toBe(403);
    expect(mockedIngest).not.toHaveBeenCalled();
  });

  it("replays payload through shared ingest service", async () => {
    mockedRequireAdmin.mockResolvedValue({
      admin: { id: "admin-1" },
    });
    mockedIngest.mockResolvedValue({
      success: true,
      statusesHandled: 1,
      correlationId: "corr-1",
    });

    const response = (await POST(
      new Request(
        "http://localhost/api/admin/notifications/weekly-analysis/webhook-replay",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({ object: "whatsapp_business_account" }),
        }
      )
    )) as Response;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      success: true,
      statusesHandled: 1,
      correlationId: "corr-1",
    });
    expect(mockedIngest).toHaveBeenCalledWith(
      expect.objectContaining({
        ingestMode: "replay_local",
        payload: { object: "whatsapp_business_account" },
      })
    );
  });

  it("returns opaque failure and captures exception on replay errors", async () => {
    mockedRequireAdmin.mockResolvedValue({
      admin: { id: "admin-1" },
    });
    mockedIngest.mockRejectedValue(new Error("forced failure"));

    const response = (await POST(
      new Request(
        "http://localhost/api/admin/notifications/weekly-analysis/webhook-replay",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({ object: "whatsapp_business_account" }),
        }
      )
    )) as Response;
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual(
      expect.objectContaining({
        success: false,
        error: "Webhook replay processing failed.",
        correlationId: expect.any(String),
      })
    );
    expect(mockedCaptureException).toHaveBeenCalledTimes(1);
  });

  it("rejects oversized payloads with HTTP 413", async () => {
    mockedRequireAdmin.mockResolvedValue({
      admin: { id: "admin-1" },
    });

    const oversizedPayload = "x".repeat(512 * 1024 + 1);
    const response = (await POST(
      new Request(
        "http://localhost/api/admin/notifications/weekly-analysis/webhook-replay",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            object: "whatsapp_business_account",
            oversizedPayload,
          }),
        }
      )
    )) as Response;
    const payload = await response.json();

    expect(response.status).toBe(413);
    expect(payload).toEqual(
      expect.objectContaining({
        success: false,
        error: "Webhook replay payload exceeds max allowed size.",
        correlationId: expect.any(String),
      })
    );
    expect(mockedIngest).not.toHaveBeenCalled();
  });
});
