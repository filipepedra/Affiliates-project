/** @jest-environment node */

import {
  createMetaCloudHttpError,
  extractMetaCloudTraceId,
} from "./delivery-errors";

describe("delivery-errors", () => {
  it("extractMetaCloudTraceId reads nested error trace id", () => {
    const traceId = extractMetaCloudTraceId({
      error: {
        fbtrace_id: "trace-from-error",
      },
    });

    expect(traceId).toBe("trace-from-error");
  });

  it("createMetaCloudHttpError parses Retry-After in HTTP-date format", () => {
    const nowMs = Date.parse("2026-03-05T00:00:00.000Z");
    const retryAt = new Date(nowMs + 45_000).toUTCString();

    const error = createMetaCloudHttpError({
      status: 429,
      body: {
        error: {
          code: 80007,
          fbtrace_id: "trace-rate-limit",
        },
      },
      retryAfterHeader: retryAt,
      nowMs,
    });

    expect(error.normalizedError).toEqual({
      provider: "meta_cloud_api",
      failureClass: "retryable",
      reasonCode: "rate_limited",
      httpStatus: 429,
      providerCode: "80007",
      providerTraceId: "trace-rate-limit",
      retryAfterSeconds: 45,
    });
  });
});
