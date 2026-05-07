import type { AuthFailureKind } from "./bridge-orchestrator";

export function isWebStuckFailure(
  failureKind: AuthFailureKind | null | undefined
): boolean {
  return failureKind === "web_stuck";
}

export function shouldShowReauthenticateAction(
  stage: "idle" | "requesting_ticket" | "bridging" | "synced" | "failed",
  failureKind: AuthFailureKind | null | undefined
): boolean {
  return stage === "failed" && !isWebStuckFailure(failureKind);
}
