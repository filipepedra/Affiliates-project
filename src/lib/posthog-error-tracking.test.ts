/** @jest-environment node */

const mockPostHogCaptureException = jest.fn();

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.mock("posthog-node", () => ({
  PostHog: jest.fn(() => ({
    capture: jest.fn(),
    captureException: mockPostHogCaptureException,
  })),
}));

import * as Sentry from "@sentry/nextjs";
import { captureServerException } from "./posthog";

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

  it("mirrors handled exceptions to Sentry and PostHog", () => {
    const error = new Error("handled failure");

    captureServerException(error, {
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
        action: "verification",
        mode: "handled",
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
});
