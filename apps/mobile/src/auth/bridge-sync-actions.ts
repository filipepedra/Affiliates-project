import type { AuthFailureKind } from "./bridge-orchestrator";

export function isWebStuckFailure(
  failureKind: AuthFailureKind | null | undefined
): boolean {
  return failureKind === "web_stuck";
}
