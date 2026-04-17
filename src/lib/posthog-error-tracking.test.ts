/** @jest-environment node */

const mockPostHogCaptureException = jest.fn().mockResolvedValue(undefined);

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.mock("posthog-node", () => ({
  PostHog: jest.fn(() => ({
    capture: jest.fn(),
    captureExceptionImmediate: mockPostHogCaptureException,
  })),
}));

import * as Sentry from "@sentry/nextjs";
import {
  capturePostHogException,
  resolveServerExceptionDistinctId,
} from "./posthog";
import { captureServerException } from "./telemetry/server-exception";

describe("captureServerException", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      POSTHOG_ERROR_TRACKING_ENABLED: "true",
      NEXT_PUBLIC_POSTHOG_KEY: "phc_test_key",
      NEXT_PUBLIC_POSTHOG_HOST: "https://us.i.posthog.com",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("mirrors handled exceptions to Sentry and PostHog", async () => {
    const error = new Error("handled failure");

    await captureServerException(error, {
      distinctId: "user_123",
      userId: "user_123",
      source: "api-route",
      feature: "unit-test",
      route: "/api/test/posthog-error-tracking",
      sentry: {
        level: "error",
        tags: {
          action: "verification",
        },
        extra: {
          mode: "handled",
          requestBody: "should_not_ship",
        },
      },
    });

    expect(Sentry.captureException).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        level: "error",
        tags: expect.objectContaining({
          feature: "unit-test",
          source: "api-route",
          route: "/api/test/posthog-error-tracking",
          action: "verification",
        }),
        extra: expect.objectContaining({
          distinctId: "user_123",
          userId: "user_123",
          mode: "handled",
          requestBody: "should_not_ship",
        }),
      })
    );
    expect(mockPostHogCaptureException).toHaveBeenCalledWith(
      error,
      "user_123",
      expect.objectContaining({
        source: "api-route",
        feature: "unit-test",
        route: "/api/test/posthog-error-tracking",
        userId: "user_123",
      })
    );
    expect(mockPostHogCaptureException).toHaveBeenCalledWith(
      error,
      "user_123",
      expect.not.objectContaining({
        requestBody: "should_not_ship",
      })
    );
  });

  it("skips PostHog exception capture when rollout flag is disabled", async () => {
    process.env.POSTHOG_ERROR_TRACKING_ENABLED = "false";

    await capturePostHogException(new Error("disabled"), {
      source: "api-route",
      feature: "unit-test",
    });

    expect(mockPostHogCaptureException).not.toHaveBeenCalled();
  });

  it("resolves distinctId fallbacks for user and system contexts", () => {
    expect(
      resolveServerExceptionDistinctId({
        userId: "user_456",
        source: "api-route",
        feature: "unit-test",
      })
    ).toBe("user_456");

    expect(
      resolveServerExceptionDistinctId({
        source: "server-component",
        feature: "unit-test",
      })
    ).toBe("system:unit-test");
  });
});
