import { render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import posthog from "posthog-js";
import { PostHogProvider } from "@/components/PostHogProvider";

jest.mock("posthog-js", () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
  },
}));

jest.mock("posthog-js/react", () => ({
  PostHogProvider: ({ children }: { children: ReactNode }) => children,
}));

describe("PostHogProvider", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEnabled = process.env.NEXT_PUBLIC_POSTHOG_ENABLED;
  const originalKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.NEXT_PUBLIC_POSTHOG_ENABLED;
    delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
  });

  afterAll(() => {
    (process as { env: Record<string, string | undefined> }).env.NODE_ENV =
      originalNodeEnv;
    process.env.NEXT_PUBLIC_POSTHOG_ENABLED = originalEnabled;
    process.env.NEXT_PUBLIC_POSTHOG_KEY = originalKey;
  });

  it("does not initialize PostHog when disabled in non-production", async () => {
    (process as { env: Record<string, string | undefined> }).env.NODE_ENV =
      "test";
    process.env.NEXT_PUBLIC_POSTHOG_ENABLED = "false";
    process.env.NEXT_PUBLIC_POSTHOG_KEY = "test-key";

    render(
      <PostHogProvider>
        <div>children</div>
      </PostHogProvider>
    );

    await waitFor(() => {
      expect(posthog.init).not.toHaveBeenCalled();
    });
  });

  it("warns when enabled without key", async () => {
    (process as { env: Record<string, string | undefined> }).env.NODE_ENV =
      "production";

    const warnSpy = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    render(
      <PostHogProvider>
        <div>children</div>
      </PostHogProvider>
    );

    await waitFor(() => {
      expect(posthog.init).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        "[PostHogProvider] NEXT_PUBLIC_POSTHOG_KEY is not configured while PostHog is enabled."
      );
    });

    warnSpy.mockRestore();
  });

  it("initializes PostHog in production with ingest proxy host", async () => {
    (process as { env: Record<string, string | undefined> }).env.NODE_ENV =
      "production";
    process.env.NEXT_PUBLIC_POSTHOG_KEY = "prod-key";
    process.env.NEXT_PUBLIC_POSTHOG_ENABLED = "false";

    render(
      <PostHogProvider>
        <div>children</div>
      </PostHogProvider>
    );

    await waitFor(() => {
      expect(posthog.init).toHaveBeenCalledWith(
        "prod-key",
        expect.objectContaining({
          api_host: "/ingest",
          defaults: "2026-01-30",
          capture_exceptions: false,
          debug: false,
        })
      );
    });
  });

  it("initializes PostHog in non-production when opt-in is true", async () => {
    (process as { env: Record<string, string | undefined> }).env.NODE_ENV =
      "test";
    process.env.NEXT_PUBLIC_POSTHOG_ENABLED = "true";
    process.env.NEXT_PUBLIC_POSTHOG_KEY = "opt-in-key";

    render(
      <PostHogProvider>
        <div>children</div>
      </PostHogProvider>
    );

    await waitFor(() => {
      expect(posthog.init).toHaveBeenCalledWith(
        "opt-in-key",
        expect.objectContaining({
          api_host: "/ingest",
          defaults: "2026-01-30",
          capture_exceptions: false,
          debug: false,
        })
      );
    });
  });
});
