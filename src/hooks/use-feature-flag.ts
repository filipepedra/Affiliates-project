"use client";

import { usePostHog } from "posthog-js/react";
import {
  type FeatureFlag,
  isFeatureFlagEnabled,
} from "@/lib/posthog-feature-flags";

export function useFeatureFlag(flagKey: FeatureFlag): boolean {
  const posthog = usePostHog();

  return isFeatureFlagEnabled(flagKey, posthog);
}
