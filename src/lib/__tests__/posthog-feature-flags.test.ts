import { isFeatureFlagEnabled } from "@/lib/posthog-feature-flags";

describe("isFeatureFlagEnabled", () => {
  it("returns false when PostHog client is unavailable", () => {
    expect(isFeatureFlagEnabled("any-flag", null)).toBe(false);
  });

  it("returns true only when PostHog reports flag as enabled", () => {
    const mockClient = {
      isFeatureEnabled: jest.fn().mockReturnValue(true),
    };

    expect(isFeatureFlagEnabled("payments-redesign", mockClient)).toBe(true);
  });

  it("returns false when PostHog reports flag as disabled", () => {
    const mockClient = {
      isFeatureEnabled: jest.fn().mockReturnValue(false),
    };

    expect(isFeatureFlagEnabled("payments-redesign", mockClient)).toBe(false);
  });

  it("returns false when PostHog throws", () => {
    const mockClient = {
      isFeatureEnabled: jest.fn().mockImplementation(() => {
        throw new Error("PostHog not initialized");
      }),
    };

    expect(isFeatureFlagEnabled("payments-redesign", mockClient)).toBe(false);
  });
});
