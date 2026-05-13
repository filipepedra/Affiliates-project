export const SPLASH_WEBVIEW_FALLBACK_MS = 3000;

export type SplashHideDecisionInput = {
  runtimeConfigOk: boolean;
  nativeAuthEnabled: boolean;
  shouldShowNativeSignIn: boolean;
  hasWebAppUrl: boolean;
};

export type SplashHideDecision = "hide_now" | "wait_for_webview" | "wait";

export function decideSplashHideStrategy(
  input: SplashHideDecisionInput
): SplashHideDecision {
  const {
    runtimeConfigOk,
    nativeAuthEnabled,
    shouldShowNativeSignIn,
    hasWebAppUrl,
  } = input;

  if (!runtimeConfigOk) {
    return "hide_now";
  }
  if (shouldShowNativeSignIn) {
    return "hide_now";
  }
  if (!nativeAuthEnabled) {
    return "hide_now";
  }
  if (hasWebAppUrl) {
    return "wait_for_webview";
  }
  return "wait";
}

// Returns true when both URLs parse and share the same origin. Used to gate
// the splash-hide callback so transient navigations to other allowed origins
// (e.g. Clerk's frontend API during handshake) do not trigger an early hide.
export function urlOriginMatches(
  candidateUrl: string | undefined,
  referenceUrl: string | undefined
): boolean {
  if (!candidateUrl || !referenceUrl) return false;
  try {
    return new URL(candidateUrl).origin === new URL(referenceUrl).origin;
  } catch {
    return false;
  }
}
