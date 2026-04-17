/** @jest-environment node */

const mockPostHogCaptureException = jest.fn().mockResolvedValue(undefined);

jest.mock("../client", () => ({
  inngest: {
    createFunction: jest.fn(
      (
        _config: unknown,
        _event: unknown,
        handler: (input: unknown) => Promise<unknown>
      ) => handler
    ),
  },
}));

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
import { posthogErrorTrackingTest } from "./test-error-tracking";

const posthogErrorTrackingTestHandler =
  posthogErrorTrackingTest as unknown as (input: {
    event: {
      data: {
        userId?: string;
      };
    };
  }) => Promise<unknown>;

describe("posthog error tracking Inngest validation", () => {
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

  it("captures Inngest test-job failures with stable distinct_id fallback", async () => {
    await expect(
      posthogErrorTrackingTestHandler({
        event: {
          data: {},
        },
      })
    ).rejects.toThrow("posthog_error_tracking_test_inngest");

    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(mockPostHogCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      "inngest:posthog-error-tracking-test",
      expect.objectContaining({
        source: "inngest",
        feature: "posthog-error-tracking-test",
        functionName: "posthog-error-tracking-test",
      })
    );
  });
});
