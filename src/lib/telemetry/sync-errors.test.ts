import * as Sentry from "@sentry/nextjs";
import {
  SyncTelemetry,
  sanitizeSyncTelemetryString,
  sanitizeSyncTelemetryExtra,
} from "./sync-errors";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  setTag: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const mockSetTag = Sentry.setTag as jest.Mock;
const mockCaptureServerException = captureServerException as jest.Mock;

describe("SyncTelemetry", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("sanitizes message and extra payload before capturing", () => {
    const error = new Error(
      "failed for email user@example.com with cpf 12345678900 and ref 1234567890"
    );

    SyncTelemetry.captureStepError(
      "sync-stage",
      error,
      {
        cpf: "12345678900",
        nested: {
          accountNumber: 123456789,
          note: "contact me at user@example.com",
        },
      },
      "non-fatal"
    );

    expect(mockCaptureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        source: "inngest",
        feature: "open-finance-sync",
        functionName: "sync-stage",
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            domain: "sync",
            stage: "sync-stage",
            severity: "non-fatal",
          }),
          extra: expect.objectContaining({
            cpf: "[REDACTED]",
            nested: expect.objectContaining({
              accountNumber: "[REDACTED]",
              note: "contact me at [REDACTED_EMAIL]",
            }),
            errorMessage: expect.stringContaining("[REDACTED_EMAIL]"),
            errorType: "Error",
            timestamp: expect.any(String),
          }),
        }),
      })
    );
  });

  it("captures user error with default stage and userId context", () => {
    SyncTelemetry.captureUserError("user-1", new Error("boom"));

    expect(mockCaptureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            stage: "user",
          }),
          extra: expect.objectContaining({
            userId: "user-1",
          }),
        }),
      })
    );
  });

  it("sets sync context tags", () => {
    SyncTelemetry.setContextTags({
      jobId: "job-1",
      userId: "user-1",
      trigger: "CLIENT",
      mode: "FULL",
    });

    expect(mockSetTag).toHaveBeenCalledWith("sync.jobId", "job-1");
    expect(mockSetTag).toHaveBeenCalledWith("sync.userId", "user-1");
    expect(mockSetTag).toHaveBeenCalledWith("sync.trigger", "CLIENT");
    expect(mockSetTag).toHaveBeenCalledWith("sync.mode", "FULL");
  });
});

describe("sync telemetry sanitizers", () => {
  it("redacts known sensitive patterns in strings", () => {
    const result = sanitizeSyncTelemetryString(
      "email user@example.com cpf 12345678900 cnpj 12345678901234 id 12345678"
    );

    expect(result).toContain("[REDACTED_EMAIL]");
    expect(result).toContain("[REDACTED_CPF]");
    expect(result).toContain("[REDACTED_CNPJ]");
    expect(result).toContain("[REDACTED_NUMBER]");
  });

  it("redacts scoped account keys by key name", () => {
    const result = sanitizeSyncTelemetryExtra({
      accountKey: "brand-1:external-account-123",
      safeCount: 2,
    }) as Record<string, unknown>;

    expect(result).toEqual({
      accountKey: "[REDACTED]",
      safeCount: 2,
    });
  });

  it("truncates deep objects", () => {
    const result = sanitizeSyncTelemetryExtra(
      {
        a: { b: { c: { d: { e: { f: "too deep" } } } } },
      },
      "",
      0
    ) as Record<string, unknown>;

    expect(result.a).toEqual({
      b: {
        c: {
          d: {
            e: "[TRUNCATED_DEPTH]",
          },
        },
      },
    });
  });
});
