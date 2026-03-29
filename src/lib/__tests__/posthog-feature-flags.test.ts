import {
  FEATURE_FLAGS,
  isFeatureFlagEnabled,
} from "@/lib/posthog-feature-flags";

describe("isFeatureFlagEnabled", () => {
  it("returns false when PostHog client is unavailable", () => {
    expect(isFeatureFlagEnabled(FEATURE_FLAGS.POSTHOG_FEATURE_FLAG, null)).toBe(
      false
    );
  });

  it("returns false when PostHog client is undefined", () => {
    expect(
      isFeatureFlagEnabled(FEATURE_FLAGS.POSTHOG_FEATURE_FLAG, undefined)
    ).toBe(false);
  });

  it("returns true only when PostHog reports flag as enabled", () => {
    const mockClient = {
      isFeatureEnabled: jest.fn().mockReturnValue(true),
    };

    expect(
      isFeatureFlagEnabled(FEATURE_FLAGS.POSTHOG_FEATURE_FLAG, mockClient)
    ).toBe(true);
  });

  it("returns false when PostHog reports flag as disabled", () => {
    const mockClient = {
      isFeatureEnabled: jest.fn().mockReturnValue(false),
    };

    expect(
      isFeatureFlagEnabled(FEATURE_FLAGS.POSTHOG_FEATURE_FLAG, mockClient)
    ).toBe(false);
  });

  it("returns false when PostHog throws", () => {
    const mockClient = {
      isFeatureEnabled: jest.fn().mockImplementation(() => {
        throw new Error("PostHog not initialized");
      }),
    };

    expect(
      isFeatureFlagEnabled(FEATURE_FLAGS.POSTHOG_FEATURE_FLAG, mockClient)
    ).toBe(false);
  });
});
