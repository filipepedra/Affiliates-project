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

  it("captures Next request errors through onRequestError", async () => {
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

    process.env.NEXT_RUNTIME = "nodejs";

    await onRequestError(error, request, context);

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

  it("derives server-action and server-component sources", async () => {
    process.env.NEXT_RUNTIME = "nodejs";

    await onRequestError(
      new Error("action failed"),
      {
        path: "/dashboard",
        method: "POST",
        headers: {},
      },
      {
        routerKind: "App Router",
        routePath: "/dashboard",
        routeType: "action",
      }
    );

    await onRequestError(
      new Error("component failed"),
      {
        path: "/dashboard",
        method: "GET",
        headers: {},
      },
      {
        routerKind: "App Router",
        routePath: "/dashboard",
        routeType: "render",
      }
    );

    expect(capturePostHogException).toHaveBeenNthCalledWith(
      1,
      expect.any(Error),
      expect.objectContaining({
        source: "server-action",
      })
    );
    expect(capturePostHogException).toHaveBeenNthCalledWith(
      2,
      expect.any(Error),
      expect.objectContaining({
        source: "server-component",
      })
    );
  });
});
