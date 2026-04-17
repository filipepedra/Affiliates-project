/** @jest-environment node */

import * as Sentry from "@sentry/nextjs";
import { capturePostHogException } from "./lib/posthog";
import { onRequestError } from "./instrumentation";

jest.mock("@sentry/nextjs", () => ({
  captureRequestError: jest.fn(),
}));

jest.mock("./lib/posthog", () => ({
  capturePostHogException: jest.fn(),
}));

describe("instrumentation onRequestError", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("captures Next request errors through onRequestError", () => {
    const error = new Error("request failed");
    const request = {
      path: "/api/test/posthog-error-tracking",
      method: "GET",
      headers: {},
    };
    const context = {
      routerKind: "App Router",
      routePath: "/api/test/posthog-error-tracking",
      routeType: "route",
    };

    onRequestError(error, request, context);

    expect(Sentry.captureRequestError).toHaveBeenCalledWith(
      error,
      request,
      context
    );
    expect(capturePostHogException).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        source: "api-route",
        feature: "next-request-runtime",
        route: "/api/test/posthog-error-tracking",
        functionName: "route",
      })
    );
  });
});
