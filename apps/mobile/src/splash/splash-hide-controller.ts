export type SplashHideDecisionInput = {
  runtimeConfigOk: boolean;
  nativeAuthEnabled: boolean;
  shouldShowNativeSignIn: boolean;
  hasWebAppUrl: boolean;
};

export type SplashHideDecision =
  | { kind: "hide_now" }
  | { kind: "wait_for_webview" }
  | { kind: "wait" };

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
    return { kind: "hide_now" };
  }
  if (shouldShowNativeSignIn) {
    return { kind: "hide_now" };
  }
  if (!nativeAuthEnabled) {
    return { kind: "hide_now" };
  }
  if (hasWebAppUrl) {
    return { kind: "wait_for_webview" };
  }
  return { kind: "wait" };
}
