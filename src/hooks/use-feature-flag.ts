"use client";

import { usePostHog } from "posthog-js/react";
import { isFeatureFlagEnabled } from "@/lib/posthog-feature-flags";

export function useFeatureFlag(flagKey: string): boolean {
  const posthog = usePostHog();

  return isFeatureFlagEnabled(flagKey, posthog);
}
