import type { PostHog } from "posthog-js";

type PostHogFeatureFlagClient =
  | Pick<PostHog, "isFeatureEnabled">
  | null
  | undefined;
export const FEATURE_FLAGS = {
  POSTHOG_FEATURE_FLAG: "posthog-feature-flag",
} as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[keyof typeof FEATURE_FLAGS];

export function isFeatureFlagEnabled(
  flagKey: FeatureFlag,
  posthogClient: PostHogFeatureFlagClient
): boolean {
  if (!posthogClient) {
    return false;
  }

  try {
    return posthogClient.isFeatureEnabled(flagKey) === true;
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      console.error(
        `[isFeatureFlagEnabled] Error checking flag '${flagKey}':`,
        error
      );
    }

    return false;
  }
}
