import * as Sentry from "@sentry/react-native";
import type { AppProfile } from "../config/runtime-policy";
import { logInternalError } from "./internal-logger";

type SentryContext = {
  stage: "bootstrap" | "webview";
  reason: string;
  profile?: AppProfile;
  host?: string;
  attempt?: number;
};

type AuthBridgeSentryContext = {
  authStage: "requesting_ticket" | "bridging" | "synced" | "failed";
  failureKind: string;
  platform: string;
  handshakeId?: string;
  provider?: "google" | "apple";
};

export function captureWrapperError(
  error: unknown,
  context: SentryContext
): void {
  Sentry.withScope(scope => {
    scope.setTag("mobile.wrapper.stage", context.stage);
    scope.setTag("mobile.wrapper.reason", context.reason);
    if (context.profile) {
      scope.setTag("mobile.wrapper.profile", context.profile);
    }
    if (context.host) {
      scope.setExtra("mobile.wrapper.host", context.host);
    }
    if (typeof context.attempt === "number") {
      scope.setExtra("mobile.wrapper.attempt", context.attempt);
    }
    Sentry.captureException(error);
  });

  const details = {
    stage: context.stage,
    reason: context.reason,
    profile: context.profile ?? "unknown",
    host: context.host ?? "unknown",
    attempt: context.attempt ?? 0,
    message: error instanceof Error ? error.message : "unknown_error",
  };

  logInternalError("sentry.capture_wrapper_error", details);
}

export function captureAuthBridgeError(
  error: unknown,
  context: AuthBridgeSentryContext
): void {
  Sentry.withScope(scope => {
    scope.setTag("mobile.auth_bridge.platform", context.platform);
    scope.setTag("mobile.auth_bridge.auth_stage", context.authStage);
    scope.setTag("mobile.auth_bridge.failure_kind", context.failureKind);
    if (context.handshakeId) {
      scope.setTag("mobile.auth_bridge.handshake_id", context.handshakeId);
    }
    if (context.provider) {
      scope.setTag("mobile.auth_bridge.provider", context.provider);
    }
    Sentry.captureException(error);
  });

  logInternalError("sentry.capture_auth_bridge_error", {
    platform: context.platform,
    authStage: context.authStage,
    failureKind: context.failureKind,
    handshakeId: context.handshakeId ?? "none",
    provider: context.provider ?? "none",
  });
}
