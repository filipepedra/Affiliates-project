import type { PostHog } from "posthog-js";

type PostHogFeatureFlagClient = Pick<PostHog, "isFeatureEnabled"> | null | undefined;

export function isFeatureFlagEnabled(
  flagKey: string,
  posthogClient: PostHogFeatureFlagClient
): boolean {
  if (!posthogClient) {
    return false;
  }

  try {
    return posthogClient.isFeatureEnabled(flagKey) === true;
  } catch {
    return false;
  }
}
