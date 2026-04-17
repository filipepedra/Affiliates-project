/** @jest-environment node */

import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { GET } from "./route";
import { capturePostHogException } from "@/lib/posthog";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/posthog", () => ({
  capturePostHogException: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

describe("posthog error tracking verification route", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (auth as jest.Mock).mockResolvedValue({ userId: "user_123" });
    process.env.VERCEL_ENV = "preview";
    process.env.POSTHOG_VERIFICATION_ENABLED = "true";
  });

  it("captures handled verification-route failures", async () => {
    const response = await GET(
      new NextRequest(
        "http://localhost/api/test/posthog-error-tracking?mode=handled"
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Handled verification error",
    });
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        distinctId: "user_123",
        userId: "user_123",
        source: "api-route",
        feature: "posthog-error-tracking-verification",
        route: "/api/test/posthog-error-tracking",
      })
    );
  });

  it("captures throw-mode verification failures before rethrowing", async () => {
    await expect(
      GET(
        new NextRequest(
          "http://localhost/api/test/posthog-error-tracking?mode=throw"
        )
      )
    ).rejects.toThrow("posthog_error_tracking_test_throw");

    expect(capturePostHogException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        distinctId: "user_123",
        userId: "user_123",
        source: "api-route",
        feature: "posthog-error-tracking-verification-throw",
        route: "/api/test/posthog-error-tracking",
      })
    );
  });

  it("returns 404 when explicit verification flag is disabled", async () => {
    process.env.POSTHOG_VERIFICATION_ENABLED = "false";

    const response = await GET(
      new NextRequest(
        "http://localhost/api/test/posthog-error-tracking?mode=handled"
      )
    );

    expect(response.status).toBe(404);
    expect(captureServerException).not.toHaveBeenCalled();
    expect(capturePostHogException).not.toHaveBeenCalled();
  });
});
