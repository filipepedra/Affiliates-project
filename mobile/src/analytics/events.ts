export const MobileAnalyticsEvents = {
  authSignInStarted: "mobile_auth_sign_in_started",
  authSignInSucceeded: "mobile_auth_sign_in_succeeded",
  authSignInFailed: "mobile_auth_sign_in_failed",
  bridgeStarted: "mobile_bridge_started",
  bridgeSucceeded: "mobile_bridge_succeeded",
  bridgeFailed: "mobile_bridge_failed",
  webviewRedirectedToLogin: "webview_redirected_to_login",
} as const;

export type MobileAuthMethod = "google" | "apple" | "demo";
export type MobileEnv = "prod" | "staging" | "dev";
