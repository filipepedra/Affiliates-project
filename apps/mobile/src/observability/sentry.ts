import * as Sentry from "@sentry/react-native";
import type { AppProfile } from "../config/runtime-policy";
import type { NativeSignInErrorClass } from "../auth/use-native-auth-bridge-client";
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

type AuthIdentityMismatchContext = {
  platform: string;
  profile: string;
  handshakeId?: string;
  expectedClerkIdHash: string;
  resolvedClerkIdHash: string;
  expectedEmailHash?: string;
  resolvedEmailHash?: string;
};

type NativeLoginBreadcrumbContext = {
  provider: "google" | "apple";
  profile: string;
  nativeRedirectMode: "strict" | "variants";
  redirectCandidateIndex: number;
  authSessionType?: string | null;
  hasCreatedSessionId: boolean;
  hasSetActive: boolean;
  errorClass?: string;
  selectedRedirectUrl?: string;
  clerkInstanceHost?: string;
  publishableKeyPrefix?: string;
  bundleId?: string;
  scheme?: string;
};

type NativeLoginErrorContext = NativeLoginBreadcrumbContext & {
  errorClass: NativeSignInErrorClass;
};

type OpenFinanceConsentSentryContext = {
  stage:
    | "consent_start"
    | "callback_received"
    | "deep_link_opened"
    | "resume_started"
    | "resume_deduped"
    | "resume_completed"
    | "resume_failed";
  outcome:
    | "success"
    | "cancelled"
    | "invalid_state"
    | "expired_state"
    | "timeout"
    | "provider_error"
    | "unknown";
  callbackKeyHash?: string;
  route?: string;
  reason?: string;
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

export function captureAuthIdentityMismatch(
  error: unknown,
  context: AuthIdentityMismatchContext
): void {
  Sentry.withScope(scope => {
    scope.setTag("auth.channel", "mobile_bridge");
    scope.setTag("bridge.correlation_id", context.handshakeId ?? "none");
    scope.setTag("env", context.profile);
    scope.setTag("route_group", "mobile");
    scope.setExtra("expectedClerkIdHash", context.expectedClerkIdHash);
    scope.setExtra("resolvedClerkIdHash", context.resolvedClerkIdHash);
    scope.setExtra("expectedEmailHash", context.expectedEmailHash ?? "none");
    scope.setExtra("resolvedEmailHash", context.resolvedEmailHash ?? "none");
    Sentry.captureException(error);
  });

  logInternalError("sentry.capture_auth_identity_mismatch", {
    platform: context.platform,
    profile: context.profile,
    handshakeId: context.handshakeId ?? "none",
    expectedClerkIdHash: context.expectedClerkIdHash,
    resolvedClerkIdHash: context.resolvedClerkIdHash,
    expectedEmailHash: context.expectedEmailHash ?? "none",
    resolvedEmailHash: context.resolvedEmailHash ?? "none",
  });
}

export function addNativeLoginBreadcrumb(
  context: NativeLoginBreadcrumbContext
): void {
  Sentry.addBreadcrumb({
    category: "mobile.auth.native_login",
    level: "info",
    type: "navigation",
    message: "native_login_attempt",
    data: {
      provider: context.provider,
      profile: context.profile,
      nativeRedirectMode: context.nativeRedirectMode,
      redirectCandidateIndex: context.redirectCandidateIndex,
      authSessionType: context.authSessionType ?? "none",
      hasCreatedSessionId: context.hasCreatedSessionId,
      hasSetActive: context.hasSetActive,
      errorClass: context.errorClass ?? "none",
      selectedRedirectUrl: context.selectedRedirectUrl ?? "none",
      clerkInstanceHost: context.clerkInstanceHost ?? "none",
      publishableKeyPrefix: context.publishableKeyPrefix ?? "none",
      bundleId: context.bundleId ?? "none",
      scheme: context.scheme ?? "none",
    },
  });
}

export function captureNativeLoginError(
  error: unknown,
  context: NativeLoginErrorContext
): void {
  Sentry.withScope(scope => {
    scope.setTag("mobile.auth.native.provider", context.provider);
    scope.setTag("mobile.auth.native.profile", context.profile);
    scope.setTag(
      "mobile.auth.native.redirect_mode",
      context.nativeRedirectMode
    );
    scope.setTag(
      "mobile.auth.native.redirect_candidate_index",
      String(context.redirectCandidateIndex)
    );
    scope.setTag("mobile.auth.native.error_class", context.errorClass);
    scope.setTag(
      "mobile.auth.native.auth_session_type",
      context.authSessionType ?? "none"
    );
    scope.setExtra(
      "mobile.auth.native.has_created_session_id",
      context.hasCreatedSessionId
    );
    scope.setExtra("mobile.auth.native.has_set_active", context.hasSetActive);
    scope.setExtra(
      "mobile.auth.native.selected_redirect_url",
      context.selectedRedirectUrl ?? "none"
    );
    scope.setExtra(
      "mobile.auth.native.clerk_instance_host",
      context.clerkInstanceHost ?? "none"
    );
    scope.setExtra(
      "mobile.auth.native.publishable_key_prefix",
      context.publishableKeyPrefix ?? "none"
    );
    scope.setExtra("mobile.auth.native.bundle_id", context.bundleId ?? "none");
    scope.setExtra("mobile.auth.native.scheme", context.scheme ?? "none");

    addNativeLoginBreadcrumb(context);
    Sentry.captureException(error);
  });

  logInternalError("sentry.capture_native_login_error", {
    provider: context.provider,
    profile: context.profile,
    nativeRedirectMode: context.nativeRedirectMode,
    redirectCandidateIndex: context.redirectCandidateIndex,
    authSessionType: context.authSessionType ?? "none",
    hasCreatedSessionId: context.hasCreatedSessionId,
    hasSetActive: context.hasSetActive,
    errorClass: context.errorClass,
    selectedRedirectUrl: context.selectedRedirectUrl ?? "none",
    clerkInstanceHost: context.clerkInstanceHost ?? "none",
    publishableKeyPrefix: context.publishableKeyPrefix ?? "none",
    bundleId: context.bundleId ?? "none",
    scheme: context.scheme ?? "none",
  });
}

type PrivacyPolicySentryContext = {
  reason: string;
};

export function capturePrivacyPolicyError(
  error: unknown,
  context: PrivacyPolicySentryContext
): void {
  Sentry.withScope(scope => {
    scope.setTag("flow", "privacy_policy");
    scope.setTag("channel", "mobile");
    scope.setTag("stage", "privacy_policy_open");
    scope.setExtra("reason", context.reason);
    Sentry.captureException(error);
  });

  logInternalError("sentry.capture_privacy_policy_error", {
    stage: "privacy_policy_open",
    reason: context.reason,
  });
}

export function captureOpenFinanceConsentError(
  error: unknown,
  context: OpenFinanceConsentSentryContext
): void {
  Sentry.withScope(scope => {
    scope.setTag("flow", "open_finance_consent");
    scope.setTag("channel", "mobile");
    scope.setTag("stage", context.stage);
    scope.setTag("outcome", context.outcome);
    if (context.callbackKeyHash) {
      scope.setTag("callback_key_hash", context.callbackKeyHash);
    }
    if (context.route) {
      scope.setExtra("route", context.route);
    }
    if (context.reason) {
      scope.setExtra("reason", context.reason);
    }
    Sentry.captureException(error);
  });

  logInternalError("sentry.capture_open_finance_consent_error", {
    stage: context.stage,
    outcome: context.outcome,
    callbackKeyHash: context.callbackKeyHash ?? "none",
    route: context.route ?? "none",
    reason: context.reason ?? "none",
  });
}
