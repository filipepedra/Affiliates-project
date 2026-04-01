export type NativeSignInResult = "success" | "cancelled" | "failed";

export function resolveNativeSignInResult(params: {
  createdSessionId: string | null;
  hasSetActive: boolean;
  authSessionType: string | undefined;
}): NativeSignInResult {
  if (params.createdSessionId && params.hasSetActive) {
    return "success";
  }

  if (
    params.authSessionType === "cancel" ||
    params.authSessionType === "dismiss"
  ) {
    return "cancelled";
  }

  return "failed";
}
