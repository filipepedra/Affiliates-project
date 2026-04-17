import { inngest } from "../client";
import { captureServerException } from "@/lib/telemetry/server-exception";

type PostHogErrorTrackingTestEvent = {
  name: "posthog/error-tracking.test";
  data: {
    userId?: string;
  };
};

export const posthogErrorTrackingTest = inngest.createFunction(
  {
    id: "posthog-error-tracking-test",
    name: "PostHog Error Tracking Test",
    retries: 0,
  },
  { event: "posthog/error-tracking.test" },
  async ({ event }) => {
    const data = (event as PostHogErrorTrackingTestEvent).data ?? {};
    const error = new Error("posthog_error_tracking_test_inngest");

    await captureServerException(error, {
      distinctId: data.userId,
      userId: data.userId,
      source: "inngest",
      feature: "posthog-error-tracking-test",
      functionName: "posthog-error-tracking-test",
      sentry: {
        tags: {
          verification_mode: "inngest",
        },
        extra: {
          eventName: "posthog/error-tracking.test",
        },
      },
    });

    throw error;
  }
);
