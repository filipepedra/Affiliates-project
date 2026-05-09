import { useCallback, useRef } from "react";
import { useAuth, useClerk, useSSO } from "@clerk/clerk-expo";
import * as AuthSession from "expo-auth-session";
import { logInternal } from "../observability/internal-logger";
import {
  addNativeLoginBreadcrumb,
  captureNativeLoginError,
} from "../observability/sentry";
import {
  resolveNativeSignInResult,
  type NativeSignInResult,
} from "./native-sign-in";

export type NativeSignInProvider = "google" | "apple";
export type NativeSignInErrorClass =
  | "redirect_configuration"
  | "provider_configuration"
  | "flow_cancelled"
  | "incomplete_result"
  | "unexpected_error";

export type NativeSignInDiagnostic = {
  debugId: string;
  provider: NativeSignInProvider;
  profile: string;
  nativeRedirectMode: "strict" | "variants";
  errorClass: NativeSignInErrorClass;
  redirectCandidateIndex: number;
  selectedRedirectUrl: string;
  clerkInstanceHost: string;
  publishableKeyPrefix: string;
  bundleId: string;
  scheme: string;
  redirectUrl: string;
  redirectUrlCandidates: string[];
  authSessionType: string;
  clerkErrorCode: string;
  hasCreatedSessionId: boolean;
  hasSetActive: boolean;
  outcome: NativeSignInResult;
  message: string;
  timestamp: string;
};

const NATIVE_SIGN_IN_STRATEGY: Record<
  NativeSignInProvider,
  "oauth_google" | "oauth_apple"
> = {
  google: "oauth_google",
  apple: "oauth_apple",
};

const CANONICAL_NATIVE_REDIRECT_URL = "teller://oauth-native-callback";
const CANONICAL_NATIVE_REDIRECT_URL_VARIANT = "teller:///oauth-native-callback";
const CANONICAL_SSO_REDIRECT_URL = "teller://sso-callback";
const CANONICAL_SSO_REDIRECT_URL_VARIANT = "teller:///sso-callback";
const CANONICAL_CALLBACK_REDIRECT_URL = "teller://callback";
const CANONICAL_CALLBACK_REDIRECT_URL_VARIANT = "teller:///callback";
const CANONICAL_NATIVE_REDIRECT_URLS = [
  CANONICAL_NATIVE_REDIRECT_URL,
  CANONICAL_NATIVE_REDIRECT_URL_VARIANT,
  CANONICAL_SSO_REDIRECT_URL,
  CANONICAL_SSO_REDIRECT_URL_VARIANT,
  CANONICAL_CALLBACK_REDIRECT_URL,
  CANONICAL_CALLBACK_REDIRECT_URL_VARIANT,
] as const;

function resolveNativeRedirectMode(
  profile: string | undefined
): "strict" | "variants" {
  const rawMode = process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE;
  if (rawMode === "strict" || rawMode === "variants") {
    return rawMode;
  }

  return profile === "production" ? "strict" : "variants";
}

function getBundleId(): string {
  return process.env.EXPO_PUBLIC_BUNDLE_IDENTIFIER ?? "unknown";
}

function getScheme(): string {
  return process.env.EXPO_PUBLIC_APP_SCHEME ?? "unknown";
}

function getPublishableKeyPrefix(): string {
  const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  return publishableKey
    ? publishableKey.split("_").slice(0, 2).join("_")
    : "missing";
}

function getClerkInstanceHost(): string {
  const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  const parts = publishableKey.split("_");
  const candidate = parts[2] ?? "";

  if (candidate.includes(".")) {
    return candidate;
  }

  return "unknown";
}

function normalizeNativeRedirectUrl(url: string): string {
  return url.replace(":///", "://");
}

function toDiagnosticRedirectUrl(url: string | undefined): string {
  return url ?? "default(clerk)";
}

const CLERK_READY_RETRY_DELAYS_MS = [200, 450] as const;

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

function resolveRedirectUrlCandidates(
  profile: string | undefined
): Array<string | undefined> {
  const explicitMode = process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE;
  const hasExplicitNativeMode =
    explicitMode === "strict" || explicitMode === "variants";
  if (
    profile !== "preview" &&
    profile !== "production" &&
    !hasExplicitNativeMode
  ) {
    return [undefined];
  }

  if (resolveNativeRedirectMode(profile) === "strict") {
    return [...CANONICAL_NATIVE_REDIRECT_URLS];
  }

  const values: string[] = [
    ...CANONICAL_NATIVE_REDIRECT_URLS,
    normalizeNativeRedirectUrl(
      AuthSession.makeRedirectUri({ path: "oauth-native-callback" })
    ),
    AuthSession.makeRedirectUri({ path: "oauth-native-callback" }),
    normalizeNativeRedirectUrl(
      AuthSession.makeRedirectUri({
        path: "oauth-native-callback",
        scheme: "teller",
      })
    ),
    AuthSession.makeRedirectUri({
      path: "oauth-native-callback",
      scheme: "teller",
    }),
  ];

  return [undefined, ...new Set(values.filter(Boolean))];
}

function buildNativeSignInDiagnostic(params: {
  provider: NativeSignInProvider;
  profile: string | undefined;
  errorClass: NativeSignInErrorClass;
  redirectCandidateIndex: number;
  redirectUrl: string | undefined;
  redirectUrlCandidates: string[];
  authSessionType: string;
  clerkErrorCode: string;
  hasCreatedSessionId: boolean;
  hasSetActive: boolean;
  outcome: NativeSignInResult;
  message: string;
}): NativeSignInDiagnostic {
  return {
    debugId: createNativeSignInDebugId(),
    provider: params.provider,
    profile: params.profile ?? "development",
    nativeRedirectMode: resolveNativeRedirectMode(params.profile),
    errorClass: params.errorClass,
    redirectCandidateIndex: params.redirectCandidateIndex,
    selectedRedirectUrl: toDiagnosticRedirectUrl(params.redirectUrl),
    clerkInstanceHost: getClerkInstanceHost(),
    publishableKeyPrefix: getPublishableKeyPrefix(),
    bundleId: getBundleId(),
    scheme: getScheme(),
    redirectUrl: toDiagnosticRedirectUrl(params.redirectUrl),
    redirectUrlCandidates: params.redirectUrlCandidates,
    authSessionType: params.authSessionType,
    clerkErrorCode: params.clerkErrorCode,
    hasCreatedSessionId: params.hasCreatedSessionId,
    hasSetActive: params.hasSetActive,
    outcome: params.outcome,
    message: params.message,
    timestamp: new Date().toISOString(),
  };
}

function isNotReadySSOResult(params: {
  createdSessionId: string | null;
  authSessionType: string | null | undefined;
}): boolean {
  return params.createdSessionId === null && params.authSessionType === null;
}

function isRedirectConfigurationError(error: unknown): boolean {
  const message = extractErrorMessage(error).toLowerCase();
  const clerkErrorCode = extractClerkErrorCode(error).toLowerCase();
  // Clerk has changed this wording before; keep the matcher intentionally
  // broad so allowlist mismatches continue through the fallback chain.
  return (
    clerkErrorCode.includes("redirect") ||
    clerkErrorCode.includes("oauth_callback_url") ||
    clerkErrorCode.includes("callback") ||
    message.includes("redirect") ||
    message.includes("oauth_callback_url") ||
    message.includes("callback url") ||
    message.includes("callback_url") ||
    message.includes("not on the list")
  );
}

function isProviderConfigurationError(error: unknown): boolean {
  const message = extractErrorMessage(error).toLowerCase();
  const clerkErrorCode = extractClerkErrorCode(error).toLowerCase();
  return (
    clerkErrorCode.includes("provider") ||
    clerkErrorCode.includes("connection") ||
    clerkErrorCode.includes("not_configured") ||
    clerkErrorCode.includes("misconfigured") ||
    message.includes("provider") ||
    message.includes("connection") ||
    message.includes("not configured") ||
    message.includes("misconfigured")
  );
}

function isFlowCancelledError(error: unknown): boolean {
  const message = extractErrorMessage(error).toLowerCase();
  return (
    message.includes("cancel") ||
    message.includes("cancelled") ||
    message.includes("dismiss")
  );
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  const fallback = "Unknown native sign-in error";
  if (!error || typeof error !== "object") {
    return fallback;
  }

  const maybeMessage = (error as { message?: unknown }).message;
  if (typeof maybeMessage === "string" && maybeMessage.trim().length > 0) {
    return maybeMessage;
  }

  const rawErrors = (error as { errors?: unknown }).errors;
  if (Array.isArray(rawErrors) && rawErrors.length > 0) {
    const firstError = rawErrors[0];
    if (firstError && typeof firstError === "object") {
      const longMessage = (firstError as { longMessage?: unknown }).longMessage;
      const shortMessage = (firstError as { message?: unknown }).message;
      if (typeof longMessage === "string" && longMessage.trim().length > 0) {
        return longMessage;
      }
      if (typeof shortMessage === "string" && shortMessage.trim().length > 0) {
        return shortMessage;
      }
    }
  }

  return fallback;
}

function extractClerkErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "none";
  }

  const rawErrors = (error as { errors?: unknown }).errors;
  if (!Array.isArray(rawErrors) || rawErrors.length === 0) {
    return "none";
  }

  const firstError = rawErrors[0];
  if (!firstError || typeof firstError !== "object") {
    return "none";
  }

  const code = (firstError as { code?: unknown }).code;
  return typeof code === "string" && code.trim().length > 0 ? code : "none";
}

export type NativeAuthBridgeClient = {
  isLoaded: boolean;
  hasNativeSession: boolean;
  requestBridgeToken: () => Promise<string | null>;
  signOutNative: () => Promise<void>;
  getLastNativeSignInDiagnostic: () => NativeSignInDiagnostic | null;
  signInWithProvider: (
    provider: NativeSignInProvider
  ) => Promise<NativeSignInResult>;
};

function createNativeSignInDebugId(): string {
  return `native-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

export function useNativeAuthBridgeClient(): NativeAuthBridgeClient {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { signOut } = useClerk();
  const { startSSOFlow } = useSSO();
  const lastNativeSignInDiagnosticRef = useRef<NativeSignInDiagnostic | null>(
    null
  );

  const requestBridgeToken = useCallback(async () => {
    if (!isLoaded || !isSignedIn) {
      return null;
    }

    try {
      const tokenWithBridgeClaim = await getToken({
        template: "teller_bridge",
      });
      if (tokenWithBridgeClaim) {
        return tokenWithBridgeClaim;
      }
    } catch {
      // Fallback to the default session token when template lookup fails.
    }

    try {
      const sessionToken = await getToken();
      if (sessionToken) {
        return sessionToken;
      }
    } catch {
      // Fall through and return null when token retrieval fails.
    }

    return null;
  }, [getToken, isLoaded, isSignedIn]);

  const signOutNative = useCallback(async () => {
    await signOut();
  }, [signOut]);

  const getLastNativeSignInDiagnostic = useCallback(() => {
    return lastNativeSignInDiagnosticRef.current;
  }, []);

  const signInWithProvider = useCallback(
    async (provider: NativeSignInProvider): Promise<NativeSignInResult> => {
      lastNativeSignInDiagnosticRef.current = null;

      if (!isLoaded) {
        const diagnostic = buildNativeSignInDiagnostic({
          provider,
          profile: process.env.EXPO_PUBLIC_APP_PROFILE ?? "development",
          errorClass: "unexpected_error",
          redirectCandidateIndex: 1,
          redirectUrl: "default(clerk)",
          redirectUrlCandidates: ["default(clerk)"],
          authSessionType: "none",
          clerkErrorCode: "none",
          hasCreatedSessionId: false,
          hasSetActive: false,
          outcome: "failed",
          message: "Clerk auth is not loaded.",
        });
        lastNativeSignInDiagnosticRef.current = diagnostic;
        return "failed";
      }

      const profile = process.env.EXPO_PUBLIC_APP_PROFILE;
      const redirectUrlCandidates = resolveRedirectUrlCandidates(profile);
      const strategy = NATIVE_SIGN_IN_STRATEGY[provider];
      const diagnosticRedirectUrlCandidates = redirectUrlCandidates.map(
        candidate => toDiagnosticRedirectUrl(candidate)
      );

      for (
        let candidateIndex = 0;
        candidateIndex < redirectUrlCandidates.length;
        candidateIndex += 1
      ) {
        const redirectUrl = redirectUrlCandidates[candidateIndex];
        const hasMoreRedirectCandidates =
          candidateIndex < redirectUrlCandidates.length - 1;

        for (
          let readyAttempt = 0;
          readyAttempt <= CLERK_READY_RETRY_DELAYS_MS.length;
          readyAttempt += 1
        ) {
          const hasMoreReadyRetries =
            readyAttempt < CLERK_READY_RETRY_DELAYS_MS.length;
          try {
            addNativeLoginBreadcrumb({
              provider,
              profile: profile ?? "development",
              redirectCandidateIndex: candidateIndex + 1,
              nativeRedirectMode: resolveNativeRedirectMode(profile),
              hasCreatedSessionId: false,
              hasSetActive: false,
              selectedRedirectUrl: toDiagnosticRedirectUrl(redirectUrl),
              clerkInstanceHost: getClerkInstanceHost(),
              publishableKeyPrefix: getPublishableKeyPrefix(),
              bundleId: getBundleId(),
              scheme: getScheme(),
            });

            logInternal("auth_bridge.native_login_attempt", {
              provider,
              profile: profile ?? "development",
              nativeRedirectMode: resolveNativeRedirectMode(profile),
              hasRedirectUrl: Boolean(redirectUrl),
              selectedRedirectUrl: toDiagnosticRedirectUrl(redirectUrl),
              redirectUrl: toDiagnosticRedirectUrl(redirectUrl),
              redirectUrlCandidates: diagnosticRedirectUrlCandidates.join(","),
              redirectUrlPath: (() => {
                if (!redirectUrl) {
                  return "none";
                }
                try {
                  const parsed = new URL(redirectUrl);
                  return parsed.pathname || "/";
                } catch {
                  return "invalid";
                }
              })(),
              redirectCandidateIndex: candidateIndex + 1,
              readyAttempt: readyAttempt + 1,
            });

            const auth = await startSSOFlow({
              strategy,
              redirectUrl,
            });

            const authSessionType = auth.authSessionResult?.type;
            const outcome = resolveNativeSignInResult({
              createdSessionId: auth.createdSessionId,
              hasSetActive: typeof auth.setActive === "function",
              authSessionType,
            });

            if (
              outcome === "failed" &&
              isNotReadySSOResult({
                createdSessionId: auth.createdSessionId,
                authSessionType: authSessionType ?? null,
              }) &&
              hasMoreReadyRetries
            ) {
              const retryDelayMs = CLERK_READY_RETRY_DELAYS_MS[readyAttempt];
              logInternal("auth_bridge.native_login_retry_not_ready", {
                provider,
                profile: profile ?? "development",
                hasRedirectUrl: Boolean(redirectUrl),
                retryDelayMs,
              });
              await delay(retryDelayMs);
              continue;
            }

            if (
              outcome === "failed" &&
              authSessionType === "success" &&
              hasMoreRedirectCandidates
            ) {
              logInternal("auth_bridge.native_login_retry_redirect_variant", {
                provider,
                profile: profile ?? "development",
                currentCandidateIndex: candidateIndex + 1,
              });
              break;
            }

            if (
              outcome === "success" &&
              auth.createdSessionId &&
              auth.setActive
            ) {
              await auth.setActive({
                session: auth.createdSessionId,
              });
            }

            if (outcome !== "success") {
              const hasSetActive = typeof auth.setActive === "function";
              logInternal("auth_bridge.native_login_incomplete_result", {
                provider,
                profile: profile ?? "development",
                outcome,
                authSessionType: authSessionType ?? "none",
                hasCreatedSessionId: Boolean(auth.createdSessionId),
              });

              if (outcome === "failed") {
                const debugId = createNativeSignInDebugId();
                const errorClass: NativeSignInErrorClass =
                  authSessionType === "success"
                    ? "redirect_configuration"
                    : "incomplete_result";
                const diagnostic = buildNativeSignInDiagnostic({
                  provider,
                  profile: profile ?? "development",
                  errorClass,
                  redirectCandidateIndex: candidateIndex + 1,
                  redirectUrl: toDiagnosticRedirectUrl(redirectUrl),
                  redirectUrlCandidates: diagnosticRedirectUrlCandidates,
                  authSessionType: authSessionType ?? "none",
                  clerkErrorCode: "none",
                  hasCreatedSessionId: Boolean(auth.createdSessionId),
                  hasSetActive,
                  outcome,
                  message: "Native sign-in returned incomplete result.",
                });
                lastNativeSignInDiagnosticRef.current = diagnostic;

                captureNativeLoginError(
                  new Error(
                    `Native sign-in returned incomplete result [${debugId}]`
                  ),
                  {
                    provider,
                    profile: profile ?? "development",
                    nativeRedirectMode: resolveNativeRedirectMode(profile),
                    redirectCandidateIndex: candidateIndex + 1,
                    authSessionType: authSessionType ?? "none",
                    hasCreatedSessionId: Boolean(auth.createdSessionId),
                    hasSetActive,
                    errorClass,
                    selectedRedirectUrl: toDiagnosticRedirectUrl(redirectUrl),
                    clerkInstanceHost: getClerkInstanceHost(),
                    publishableKeyPrefix: getPublishableKeyPrefix(),
                    bundleId: getBundleId(),
                    scheme: getScheme(),
                  }
                );
                logInternal("auth_bridge.native_login_diagnostic", {
                  debugId: diagnostic.debugId,
                  provider,
                  profile: profile ?? "development",
                  errorClass,
                  redirectCandidateIndex: candidateIndex + 1,
                });
              }
            }

            return outcome;
          } catch (error) {
            const errorClass: NativeSignInErrorClass =
              isRedirectConfigurationError(error)
                ? "redirect_configuration"
                : isProviderConfigurationError(error)
                  ? "provider_configuration"
                  : isFlowCancelledError(error)
                    ? "flow_cancelled"
                    : "unexpected_error";
            const message = extractErrorMessage(error);
            const clerkErrorCode = extractClerkErrorCode(error);
            const diagnostic = buildNativeSignInDiagnostic({
              provider,
              profile: profile ?? "development",
              errorClass,
              redirectCandidateIndex: candidateIndex + 1,
              redirectUrl: toDiagnosticRedirectUrl(redirectUrl),
              redirectUrlCandidates: diagnosticRedirectUrlCandidates,
              authSessionType: "error",
              clerkErrorCode,
              hasCreatedSessionId: false,
              hasSetActive: false,
              outcome: errorClass === "flow_cancelled" ? "cancelled" : "failed",
              message,
            });
            lastNativeSignInDiagnosticRef.current = diagnostic;

            const shouldCaptureNativeLoginError =
              errorClass !== "flow_cancelled" &&
              !(
                errorClass === "redirect_configuration" &&
                hasMoreRedirectCandidates
              );

            if (shouldCaptureNativeLoginError) {
              captureNativeLoginError(error, {
                provider,
                profile: profile ?? "development",
                nativeRedirectMode: resolveNativeRedirectMode(profile),
                redirectCandidateIndex: candidateIndex + 1,
                authSessionType: "error",
                hasCreatedSessionId: false,
                hasSetActive: false,
                errorClass,
                selectedRedirectUrl: toDiagnosticRedirectUrl(redirectUrl),
                clerkInstanceHost: getClerkInstanceHost(),
                publishableKeyPrefix: getPublishableKeyPrefix(),
                bundleId: getBundleId(),
                scheme: getScheme(),
              });
            }
            logInternal("auth_bridge.native_login_diagnostic", {
              debugId: diagnostic.debugId,
              provider,
              profile: profile ?? "development",
              errorClass,
              redirectCandidateIndex: candidateIndex + 1,
            });

            if (errorClass === "flow_cancelled") {
              return "cancelled";
            }

            if (
              isRedirectConfigurationError(error) &&
              hasMoreRedirectCandidates
            ) {
              logInternal("auth_bridge.native_login_redirect_error_retry", {
                provider,
                profile: profile ?? "development",
                currentCandidateIndex: candidateIndex + 1,
              });
              break;
            }
            throw error;
          }
        }
      }

      lastNativeSignInDiagnosticRef.current = buildNativeSignInDiagnostic({
        provider,
        profile,
        errorClass: "incomplete_result",
        redirectCandidateIndex: redirectUrlCandidates.length,
        redirectUrl: redirectUrlCandidates[redirectUrlCandidates.length - 1],
        redirectUrlCandidates: diagnosticRedirectUrlCandidates,
        authSessionType: "none",
        clerkErrorCode: "none",
        hasCreatedSessionId: false,
        hasSetActive: false,
        outcome: "failed",
        message: "Native sign-in exhausted all ready retries without a result.",
      });

      return "failed";
    },
    [isLoaded, startSSOFlow]
  );

  return {
    isLoaded,
    hasNativeSession: Boolean(isLoaded && isSignedIn),
    requestBridgeToken,
    signOutNative,
    getLastNativeSignInDiagnostic,
    signInWithProvider,
  };
}
