import { useCallback, useRef } from "react";
import { useAuth, useClerk, useSSO } from "@clerk/clerk-expo";
import * as AuthSession from "expo-auth-session";
import * as Linking from "expo-linking";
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
  errorClass: NativeSignInErrorClass;
  redirectCandidateIndex: number;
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

function shouldUseNativeRedirectUrl(profile: string | undefined): boolean {
  return profile === "preview" || profile === "production";
}

function shouldUseRedirectUrlVariants(profile: string | undefined): boolean {
  const rawFlag = process.env.EXPO_PUBLIC_NATIVE_REDIRECT_VARIANTS;
  if (rawFlag === "true") {
    return true;
  }
  if (rawFlag === "false") {
    return false;
  }

  return shouldUseNativeRedirectUrl(profile);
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
  if (!shouldUseNativeRedirectUrl(profile)) {
    return [undefined];
  }

  if (!shouldUseRedirectUrlVariants(profile)) {
    return [undefined];
  }

  const callbackPaths = ["oauth-native-callback", "sso-callback"];
  const values: string[] = [];

  const pushCandidate = (value: string | undefined) => {
    const trimmed = value?.trim();
    if (trimmed) {
      values.push(trimmed);
    }
  };

  for (const callbackPath of callbackPaths) {
    const linkingRedirectUrl = Linking.createURL(callbackPath);
    const authSessionRedirectUrl = AuthSession.makeRedirectUri({
      path: callbackPath,
    });
    const authSessionRedirectUrlWithScheme = AuthSession.makeRedirectUri({
      path: callbackPath,
      scheme: "teller",
    });
    const authSessionTripleSlashRedirectUrl = AuthSession.makeRedirectUri({
      path: callbackPath,
      scheme: "teller",
      isTripleSlashed: true,
    });

    pushCandidate(normalizeNativeRedirectUrl(linkingRedirectUrl));
    pushCandidate(linkingRedirectUrl);
    pushCandidate(normalizeNativeRedirectUrl(authSessionRedirectUrl));
    pushCandidate(authSessionRedirectUrl);
    pushCandidate(normalizeNativeRedirectUrl(authSessionRedirectUrlWithScheme));
    pushCandidate(authSessionRedirectUrlWithScheme);
    pushCandidate(normalizeNativeRedirectUrl(authSessionTripleSlashRedirectUrl));
    pushCandidate(authSessionTripleSlashRedirectUrl);
  }

  const seen = new Set<string>();
  const candidates: Array<string | undefined> = [undefined];
  seen.add("__default__");
  for (const value of values) {
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    candidates.push(value);
  }

  return candidates.length > 0 ? candidates : [undefined];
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
  return (
    clerkErrorCode.includes("redirect") ||
    clerkErrorCode.includes("oauth_callback_url") ||
    message.includes("redirect") ||
    message.includes("oauth_callback_url") ||
    message.includes("callback url")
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
        const diagnostic: NativeSignInDiagnostic = {
          debugId: createNativeSignInDebugId(),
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
          timestamp: new Date().toISOString(),
        };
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
              hasCreatedSessionId: false,
              hasSetActive: false,
            });

            logInternal("auth_bridge.native_login_attempt", {
              provider,
              profile: profile ?? "development",
              hasRedirectUrl: Boolean(redirectUrl),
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
                const diagnostic: NativeSignInDiagnostic = {
                  debugId,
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
                  timestamp: new Date().toISOString(),
                };
                lastNativeSignInDiagnosticRef.current = diagnostic;

                captureNativeLoginError(
                  new Error(
                    `Native sign-in returned incomplete result [${debugId}]`
                  ),
                  {
                    provider,
                    profile: profile ?? "development",
                    redirectCandidateIndex: candidateIndex + 1,
                    authSessionType: authSessionType ?? "none",
                    hasCreatedSessionId: Boolean(auth.createdSessionId),
                    hasSetActive,
                    errorClass,
                  }
                );
                logInternal("auth_bridge.native_login_diagnostic", {
                  debugId,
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
            const message =
              extractErrorMessage(error);
            const clerkErrorCode = extractClerkErrorCode(error);
            const debugId = createNativeSignInDebugId();
            const diagnostic: NativeSignInDiagnostic = {
              debugId,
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
              timestamp: new Date().toISOString(),
            };
            lastNativeSignInDiagnosticRef.current = diagnostic;

            captureNativeLoginError(error, {
              provider,
              profile: profile ?? "development",
              redirectCandidateIndex: candidateIndex + 1,
              authSessionType: "error",
              hasCreatedSessionId: false,
              hasSetActive: false,
              errorClass,
            });
            logInternal("auth_bridge.native_login_diagnostic", {
              debugId,
              provider,
              profile: profile ?? "development",
              errorClass,
              redirectCandidateIndex: candidateIndex + 1,
            });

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
