import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AppState,
  type AppStateStatus,
  Image,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView as SafeAreaViewCtx } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as Application from "expo-application";
import * as SplashScreen from "expo-splash-screen";
import * as WebBrowser from "expo-web-browser";

import {
  createRuntimeConfig,
  type RuntimeConfigFailure,
} from "./src/config/runtime-policy";
import {
  BRIDGE_PROTOCOL_VERSION,
  type BridgeEventFromNative,
  type BridgeEventFromWeb,
} from "./src/bridge/contracts";
import {
  BRIDGE_AUTH_EVENT_DEDUPE_WINDOW_MS,
  BRIDGE_FOREGROUND_REFRESH_MIN_INTERVAL_MS,
  bridgeAuthSyncReducer,
  canAcceptAuthenticatedWebState,
  canStartBridgeSync,
  compareBridgeIdentity,
  getRecoveryRetryDecision,
  initialBridgeAuthSyncState,
  isRecoveryTrigger,
  mapBridgeRouteErrorToFailureKind,
  shouldForceLoginRequiredAfterFailure,
  shouldIgnoreWebAuthStateEvent,
  shouldRunForegroundRefresh,
  type AuthFailureKind,
  type AuthSyncTrigger,
  type ReauthenticateFailureKind,
} from "./src/auth/bridge-orchestrator";
import { recoverFromWebAppStuck } from "./src/auth/web-stuck-recovery";
import { requestBridgeTicket } from "./src/auth/bridge-api";
import { type NativeSignInResult } from "./src/auth/native-sign-in";
import {
  type NativeSignInDiagnostic,
  type NativeSignInProvider,
} from "./src/auth/use-native-auth-bridge-client";
import { MOBILE_COPY } from "./src/ui/copy";
import {
  WebAppContainer,
  type WebAppContainerHandle,
} from "./src/webview/web-app-container";
import {
  captureAuthBridgeError,
  captureAuthIdentityMismatch,
  captureOpenFinanceConsentError,
  capturePrivacyPolicyError,
  captureWrapperError,
} from "./src/observability/sentry";
import { logInternal } from "./src/observability/internal-logger";
import {
  SPLASH_WEBVIEW_FALLBACK_MS,
  decideSplashHideStrategy,
  urlOriginMatches,
} from "./src/splash/splash-hide-controller";
import { hmacForTelemetry } from "./src/lib/bridge-telemetry";
import { colors, spacing, typography } from "./src/theme";
import GOOGLE_AUTH_ICON from "./assets/auth/google.png";
import APPLE_AUTH_ICON from "./assets/auth/apple.png";
import {
  buildCallbackKey,
  hashCallbackKey,
  type OpenFinanceConsentOutcome,
} from "@teller/open-finance-shared";
import {
  checkAndMarkProcessedCallbackKey,
  parseConsentCallbackDeepLink,
} from "./src/open-finance/consent-callback";

const HANDSHAKE_STEP_TIMEOUT_MS = 15000;
// Give the web bridge enough time to complete the post-OAuth redirect and
// emit its success event before native recovery forces a login-required state.
const BRIDGE_WEB_EVENT_TIMEOUT_MS = 15000;
// Grace window before declaring desync when web reports logged-out while the
// native session still exists. During delete-account / logout the web emits
// `web.auth_state=false` slightly before `web.logout_intent`; without this
// delay the bridge fires a bogus desync + Sentry alert + recovery rebridge.
const LOGOUT_DESYNC_GRACE_MS = 1500;
const AUTH_BRIDGE_FAILURE_KINDS = {
  sessionDesyncDetected: "session_desync_detected",
  refreshRebridgeFailed: "refresh_rebridge_failed",
  refreshRebridgeExhausted: "refresh_rebridge_exhausted",
} as const;
const OPEN_FINANCE_CALLBACK_PATH = "/nova-conexao/callback";

SplashScreen.setOptions({
  duration: 250,
  fade: true,
});
void SplashScreen.preventAutoHideAsync();

function buildCallbackResumeUrl(params: {
  runtimeWebAppUrl: string;
  outcome: OpenFinanceConsentOutcome;
  deduped?: boolean;
}): string {
  const parsedRuntimeUrl = new URL(params.runtimeWebAppUrl);
  parsedRuntimeUrl.pathname = OPEN_FINANCE_CALLBACK_PATH;
  parsedRuntimeUrl.searchParams.set("mobile_callback_resume", "1");
  parsedRuntimeUrl.searchParams.set("outcome", params.outcome);
  if (params.deduped) {
    parsedRuntimeUrl.searchParams.set("deduped", "1");
  }
  return parsedRuntimeUrl.toString();
}

function buildConsentDestinationUrl(params: {
  runtimeWebAppUrl: string;
  outcome: OpenFinanceConsentOutcome;
  resumeUrl?: string;
  deduped?: boolean;
}): string {
  if (params.outcome === "success" && params.resumeUrl) {
    return params.resumeUrl;
  }

  if (params.outcome === "success" && params.deduped) {
    const parsedRuntimeUrl = new URL(params.runtimeWebAppUrl);
    parsedRuntimeUrl.pathname = "/conexoes-bancos";
    parsedRuntimeUrl.search = "";
    return parsedRuntimeUrl.toString();
  }

  return buildCallbackResumeUrl({
    runtimeWebAppUrl: params.runtimeWebAppUrl,
    outcome: params.outcome,
    deduped: params.deduped,
  });
}

function createHandshakeId(trigger: AuthSyncTrigger): string {
  return `${trigger}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function withHandshakeId(url: string, handshakeId: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.get("handshakeId")) {
      parsed.searchParams.set("handshakeId", handshakeId);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function normalizeBridgeUrlForDevice(
  bridgeUrl: string,
  runtimeWebAppUrl: string
): string {
  try {
    const parsedBridgeUrl = new URL(bridgeUrl);
    const hostname = parsedBridgeUrl.hostname.toLowerCase();
    const isNonRoutableHost =
      hostname === "0.0.0.0" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname === "localhost";

    if (!isNonRoutableHost) {
      return bridgeUrl;
    }

    const runtimeOrigin = new URL(runtimeWebAppUrl);
    parsedBridgeUrl.protocol = runtimeOrigin.protocol;
    parsedBridgeUrl.host = runtimeOrigin.host;
    return parsedBridgeUrl.toString();
  } catch {
    return bridgeUrl;
  }
}

function mapWebBridgeReasonToFailureKind(reasonCode?: string): AuthFailureKind {
  switch (reasonCode) {
    case "ticket_invalid":
      return "invalid_token";
    case "ticket_expired":
      return "auth_denied";
    case "clerk_unavailable":
      return "network_error";
    case "identity_mismatch":
      return "identity_mismatch";
    default:
      return "internal_error";
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
) {
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error(`${label}_timeout`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

function BootFailureScreen({
  failure,
  onRetry,
}: {
  failure: RuntimeConfigFailure;
  onRetry: () => void;
}) {
  return (
    <SafeAreaView style={styles.fullscreen}>
      <View style={styles.centered}>
        <Text style={styles.title}>{MOBILE_COPY.errors.bootstrapTitle}</Text>
        <Text style={styles.message}>{failure.userMessage}</Text>
        <Pressable onPress={onRetry} style={styles.retryButton}>
          <Text style={styles.retryButtonText}>
            {MOBILE_COPY.actions.retry}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function NativeSignInScreen({
  isSubmitting,
  submittingProvider,
  errorMessage,
  diagnostic,
  runtimeProfile,
  runtimeWebAppHost,
  runtimeBundleId,
  runtimeScheme,
  runtimeClerkInstanceHost,
  runtimeSelectedRedirectUrl,
  runtimePublishableKeyPrefix,
  runtimeNativeRedirectMode,
  onSignIn,
}: {
  isSubmitting: boolean;
  submittingProvider: NativeSignInProvider | null;
  errorMessage: string | null;
  diagnostic: NativeSignInDiagnostic | null;
  runtimeProfile: string;
  runtimeWebAppHost: string;
  runtimeBundleId: string;
  runtimeScheme: string;
  runtimeClerkInstanceHost: string;
  runtimeSelectedRedirectUrl: string;
  runtimePublishableKeyPrefix: string;
  runtimeNativeRedirectMode: "strict" | "variants";
  onSignIn: (provider: NativeSignInProvider) => void;
}) {
  const shouldShowDetailedDiagnostic = runtimeProfile !== "production";

  const handleOpenPrivacyPolicy = async () => {
    try {
      await WebBrowser.openBrowserAsync(MOBILE_COPY.links.privacyPolicy);
    } catch (error) {
      capturePrivacyPolicyError(error, {
        reason: "system_browser_open_failed",
      });
    }
  };

  return (
    <SafeAreaView style={styles.nativeSignInScreen}>
      <>
        <View style={styles.nativeSignInHeader}>
          <Text style={styles.nativeSignInLogoText}>Teller</Text>
        </View>
        <View style={styles.nativeSignInFooter}>
          <Text style={styles.nativeSignInTitle}>
            {MOBILE_COPY.states.signInTitle}
          </Text>
          <Text style={styles.nativeSignInSubtitle}>
            {MOBILE_COPY.states.signInSubtitle}
          </Text>
          {errorMessage ? (
            <Text style={styles.signInErrorText}>{errorMessage}</Text>
          ) : null}
          {errorMessage && diagnostic ? (
            <View style={styles.signInDiagnosticBox}>
              <Text style={styles.signInDiagnosticTitle}>
                {MOBILE_COPY.errors.nativeSignInDiagnosticTitle}
              </Text>
              <Text style={styles.signInDiagnosticText}>
                {`debugId: ${diagnostic.debugId}`}
              </Text>
              {shouldShowDetailedDiagnostic ? (
                <>
                  <Text style={styles.signInDiagnosticText}>
                    {`errorClass: ${diagnostic.errorClass}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`profile: ${diagnostic.profile}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`runtimeProfile: ${runtimeProfile}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`runtimeWebAppHost: ${runtimeWebAppHost}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`runtimeBundleId: ${runtimeBundleId}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`runtimeScheme: ${runtimeScheme}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`clerkInstanceHost: ${runtimeClerkInstanceHost}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`selectedRedirectUrl: ${runtimeSelectedRedirectUrl}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`publishableKeyPrefix: ${runtimePublishableKeyPrefix}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`nativeRedirectMode: ${runtimeNativeRedirectMode}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`redirectCandidateIndex: ${diagnostic.redirectCandidateIndex}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`redirectUrl: ${diagnostic.redirectUrl}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`clerkErrorCode: ${diagnostic.clerkErrorCode}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`authSessionType: ${diagnostic.authSessionType}`}
                  </Text>
                  <Text style={styles.signInDiagnosticText}>
                    {`message: ${diagnostic.message}`}
                  </Text>
                  {diagnostic.redirectUrlCandidates.map((candidate, index) => (
                    <Text
                      key={`candidate-${index + 1}-${candidate}`}
                      style={styles.signInDiagnosticText}
                    >
                      {`candidate[${index + 1}]: ${candidate}`}
                    </Text>
                  ))}
                </>
              ) : (
                <Text style={styles.signInDiagnosticText}>
                  Use esse codigo de suporte ao falar com a equipe.
                </Text>
              )}
            </View>
          ) : null}
          <View style={styles.nativeSignInButtonsGroup}>
            <Pressable
              disabled={isSubmitting}
              onPress={() => onSignIn("google")}
              style={[
                styles.nativeSignInButtonBase,
                styles.nativeSignInGoogleButton,
                isSubmitting ? styles.disabledButton : undefined,
              ]}
            >
              <View style={styles.nativeSignInButtonContent}>
                <Image
                  source={GOOGLE_AUTH_ICON}
                  style={styles.nativeSignInIcon}
                  resizeMode="contain"
                />
                <Text style={styles.nativeSignInGoogleButtonText}>
                  {isSubmitting && submittingProvider === "google"
                    ? MOBILE_COPY.states.loading
                    : MOBILE_COPY.actions.signInWithGoogle}
                </Text>
              </View>
            </Pressable>
            <Pressable
              disabled={isSubmitting}
              onPress={() => onSignIn("apple")}
              style={[
                styles.nativeSignInButtonBase,
                styles.nativeSignInAppleButton,
                isSubmitting ? styles.disabledButton : undefined,
              ]}
            >
              <View style={styles.nativeSignInButtonContent}>
                <Image
                  source={APPLE_AUTH_ICON}
                  style={styles.nativeSignInIcon}
                  resizeMode="contain"
                />
                <Text style={styles.nativeSignInAppleButtonText}>
                  {isSubmitting && submittingProvider === "apple"
                    ? MOBILE_COPY.states.loading
                    : MOBILE_COPY.actions.signInWithApple}
                </Text>
              </View>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={MOBILE_COPY.actions.viewPrivacyPolicy}
            hitSlop={10}
            onPress={handleOpenPrivacyPolicy}
          >
            <Text style={styles.nativeSignInPrivacyLink}>
              {MOBILE_COPY.actions.viewPrivacyPolicy}
            </Text>
          </Pressable>
        </View>
      </>
    </SafeAreaView>
  );
}

export type NativeAuthBridgeAdapter = {
  supportsNativeSignIn: boolean;
  isLoaded: boolean;
  hasNativeSession: boolean;
  requestBridgeToken: () => Promise<string | null>;
  signOutNative: () => Promise<void>;
  getLastNativeSignInDiagnostic: () => NativeSignInDiagnostic | null;
  signInWithProvider: (
    provider: NativeSignInProvider
  ) => Promise<NativeSignInResult>;
};

type AppProps = {
  nativeAuth?: NativeAuthBridgeAdapter;
};

const NOOP_NATIVE_AUTH: NativeAuthBridgeAdapter = {
  supportsNativeSignIn: false,
  isLoaded: true,
  hasNativeSession: false,
  requestBridgeToken: async () => null,
  signOutNative: async () => undefined,
  getLastNativeSignInDiagnostic: () => null,
  signInWithProvider: async () => "failed",
};

export default function App({ nativeAuth = NOOP_NATIVE_AUTH }: AppProps) {
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const runtimeConfig = useMemo(
    () => createRuntimeConfig(),
    [bootstrapAttempt]
  );
  const runtimeBundleId =
    Application.applicationId ??
    process.env.EXPO_PUBLIC_BUNDLE_IDENTIFIER ??
    "unknown";
  const runtimeScheme = process.env.EXPO_PUBLIC_APP_SCHEME ?? "teller";
  const runtimePublishableKey =
    process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  const runtimePublishableKeyPrefix = runtimePublishableKey
    ? runtimePublishableKey.split("_").slice(0, 2).join("_")
    : "missing";
  const runtimeClerkInstanceHost = runtimePublishableKey.includes(".")
    ? (runtimePublishableKey.split("_")[2] ?? "unknown")
    : "unknown";
  const runtimeSelectedRedirectUrl =
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE === "variants"
      ? "teller://oauth-native-callback (variants)"
      : "teller://oauth-native-callback";
  const runtimeNativeRedirectMode: "strict" | "variants" =
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE === "strict" ||
    (process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE !== "variants" &&
      runtimeConfig.profile === "production")
      ? "strict"
      : "variants";
  const webAppRef = useRef<WebAppContainerHandle | null>(null);
  const bridgeInFlightRef = useRef(false);
  const consentResumeInFlightRef = useRef(false);
  const recoveryRetryAttemptRef = useRef(0);
  const appOpenAtMsRef = useRef(Date.now());
  const appOpenAuthAttemptLoggedRef = useRef(false);
  const authSuccessLatencyLoggedRef = useRef(false);
  const splashHiddenRef = useRef(false);
  const webAppFirstLoadDoneRef = useRef(false);
  const recoveryRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const bridgeWebEventTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const bridgePageLoadedResetRef = useRef<(() => void) | null>(null);
  const runBridgeHandshakeRef = useRef<
    ((trigger: AuthSyncTrigger) => Promise<void>) | null
  >(null);
  const lastWebAuthStateRef = useRef<{
    isAuthenticated: boolean | null;
    at: number | null;
  }>({
    isAuthenticated: null,
    at: null,
  });
  const lastSuccessfulBridgeResultHandshakeRef = useRef<string | null>(null);
  const activeBridgeIdentityRef = useRef<{
    handshakeId: string;
    expectedClerkId: string;
    expectedEmail?: string;
  } | null>(null);
  const webStuckRecoveryInFlightRef = useRef(false);
  const lastAppStateRef = useRef<AppStateStatus>(AppState.currentState);
  const initialHandshakeRequestedRef = useRef(false);
  const pendingDesyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [bridgeState, dispatchBridge] = useReducer(
    bridgeAuthSyncReducer,
    initialBridgeAuthSyncState
  );
  const bridgeStateRef = useRef(initialBridgeAuthSyncState);
  const hasNativeSessionRef = useRef(nativeAuth.hasNativeSession);
  const [webAppUrl, setWebAppUrl] = useState<string>("");
  const [isNativeSignInSubmitting, setIsNativeSignInSubmitting] =
    useState(false);
  const [submittingSignInProvider, setSubmittingSignInProvider] =
    useState<NativeSignInProvider | null>(null);
  const [nativeSignInError, setNativeSignInError] = useState<string | null>(
    null
  );
  const [nativeSignInDiagnostic, setNativeSignInDiagnostic] =
    useState<NativeSignInDiagnostic | null>(null);
  const signOutNative = nativeAuth.signOutNative;
  const nativeAuthEnabled = nativeAuth.supportsNativeSignIn;
  const shouldShowNativeSignInLoading =
    nativeAuthEnabled && !nativeAuth.isLoaded;
  const shouldShowNativeSignIn =
    nativeAuthEnabled && nativeAuth.isLoaded && !nativeAuth.hasNativeSession;

  const sendNativeEvent = useCallback((event: BridgeEventFromNative) => {
    if (!webAppRef.current) {
      logInternal("bridge.native_event_skipped_no_webview", {
        type: event.type,
      });
      return;
    }

    webAppRef.current.postNativeEvent(event);
    logInternal("bridge.native_event_sent", {
      type: event.type,
      version: event.version,
    });
  }, []);

  const clearRecoveryRetryTimer = useCallback(() => {
    if (recoveryRetryTimerRef.current) {
      clearTimeout(recoveryRetryTimerRef.current);
      recoveryRetryTimerRef.current = null;
    }
  }, []);

  const clearPendingDesyncTimer = useCallback(() => {
    if (pendingDesyncTimerRef.current !== null) {
      clearTimeout(pendingDesyncTimerRef.current);
      pendingDesyncTimerRef.current = null;
    }
  }, []);

  const clearBridgeWebEventTimer = useCallback(() => {
    bridgePageLoadedResetRef.current = null;
    if (bridgeWebEventTimerRef.current) {
      clearTimeout(bridgeWebEventTimerRef.current);
      bridgeWebEventTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    bridgeStateRef.current = bridgeState;
  }, [bridgeState]);

  useEffect(() => {
    hasNativeSessionRef.current = nativeAuth.hasNativeSession;
  }, [nativeAuth.hasNativeSession]);

  useEffect(() => {
    if (!runtimeConfig.ok) {
      return;
    }

    if (!nativeAuth.supportsNativeSignIn) {
      setWebAppUrl(runtimeConfig.webAppUrl);
      return;
    }

    if (!nativeAuth.hasNativeSession) {
      setWebAppUrl("");
    }
  }, [
    nativeAuth.hasNativeSession,
    nativeAuth.supportsNativeSignIn,
    runtimeConfig,
  ]);

  useEffect(() => {
    dispatchBridge({
      type: "NATIVE_SESSION_UPDATED",
      hasNativeSession: nativeAuth.hasNativeSession,
    });

    if (!nativeAuth.hasNativeSession) {
      initialHandshakeRequestedRef.current = false;
      recoveryRetryAttemptRef.current = 0;
      clearRecoveryRetryTimer();
      clearBridgeWebEventTimer();
      lastSuccessfulBridgeResultHandshakeRef.current = null;
      activeBridgeIdentityRef.current = null;
      webStuckRecoveryInFlightRef.current = false;
      lastWebAuthStateRef.current = {
        isAuthenticated: null,
        at: null,
      };
    } else {
      setNativeSignInError(null);
      setNativeSignInDiagnostic(null);
    }
  }, [
    clearBridgeWebEventTimer,
    clearRecoveryRetryTimer,
    nativeAuth.hasNativeSession,
  ]);

  const handleNativeSignIn = useCallback(
    async (provider: NativeSignInProvider) => {
      if (isNativeSignInSubmitting) {
        return;
      }

      setNativeSignInError(null);
      setNativeSignInDiagnostic(null);
      setSubmittingSignInProvider(provider);
      setIsNativeSignInSubmitting(true);
      logInternal("native_login_started", {
        provider,
      });

      try {
        const result = await nativeAuth.signInWithProvider(provider);

        if (result === "success") {
          logInternal("native_login_success", {
            provider,
          });
          return;
        }

        if (result === "cancelled") {
          logInternal("native_login_cancelled", {
            provider,
          });
          return;
        }

        setNativeSignInError(MOBILE_COPY.errors.nativeSignInFailed);
        const diagnostic = nativeAuth.getLastNativeSignInDiagnostic();
        setNativeSignInDiagnostic(diagnostic);
        if (diagnostic?.errorClass === "redirect_configuration") {
          logInternal("native_login_redirect_config_detected", {
            debugId: diagnostic.debugId,
            provider,
            profile: diagnostic.profile,
          });
        }
        captureAuthBridgeError(new Error(`Native ${provider} sign-in failed`), {
          authStage: "failed",
          failureKind: "native_sign_in_failed",
          platform: Platform.OS,
          provider,
        });
        logInternal("native_login_failed", {
          provider,
        });
      } catch (error) {
        setNativeSignInError(MOBILE_COPY.errors.nativeSignInFailed);
        const diagnostic = nativeAuth.getLastNativeSignInDiagnostic();
        setNativeSignInDiagnostic(diagnostic);
        if (diagnostic?.errorClass === "redirect_configuration") {
          logInternal("native_login_redirect_config_detected", {
            debugId: diagnostic.debugId,
            provider,
            profile: diagnostic.profile,
          });
        }
        captureAuthBridgeError(error, {
          authStage: "failed",
          failureKind: "native_sign_in_failed",
          platform: Platform.OS,
          provider,
        });
        logInternal("native_login_failed", {
          provider,
        });
      } finally {
        setIsNativeSignInSubmitting(false);
        setSubmittingSignInProvider(null);
      }
    },
    [isNativeSignInSubmitting, nativeAuth]
  );

  const sendAuthSyncStage = useCallback(
    (stage: "requesting_ticket" | "bridging" | "synced" | "failed") => {
      sendNativeEvent({
        version: BRIDGE_PROTOCOL_VERSION,
        type: "native.auth_sync_stage",
        payload: {
          stage,
        },
      });
    },
    [sendNativeEvent]
  );

  const reemitAuthSyncStageToWeb = useCallback(
    (origin: "web_ready") => {
      const currentStage = bridgeStateRef.current.stage;
      if (
        currentStage !== "requesting_ticket" &&
        currentStage !== "bridging" &&
        currentStage !== "synced" &&
        currentStage !== "failed"
      ) {
        return;
      }

      sendAuthSyncStage(currentStage);
      logInternal("auth_bridge.stage_reemitted", {
        origin,
        stage: currentStage,
      });
    },
    [sendAuthSyncStage]
  );

  const forceReauthenticate = useCallback(
    async (failureKind: ReauthenticateFailureKind, reason: string) => {
      clearRecoveryRetryTimer();
      clearBridgeWebEventTimer();
      recoveryRetryAttemptRef.current = 0;
      bridgeInFlightRef.current = false;
      webStuckRecoveryInFlightRef.current = false;
      activeBridgeIdentityRef.current = null;
      logInternal("auth_bridge.reauth_requested", {
        failureKind,
        reason,
      });
      logInternal("auth_bridge.login_required_transition", {
        reason,
        failureKind,
      });
      try {
        await signOutNative();
      } catch (error) {
        logInternal("auth_bridge.force_signout_failed", {
          failureKind,
          reason,
        });
        captureAuthBridgeError(error, {
          authStage: "failed",
          failureKind: "force_signout_failed",
          platform: Platform.OS,
        });
      } finally {
        dispatchBridge({
          type: "NATIVE_SESSION_UPDATED",
          hasNativeSession: false,
        });
        setWebAppUrl("");
        setNativeSignInError(null);
      }
    },
    [clearBridgeWebEventTimer, clearRecoveryRetryTimer, signOutNative]
  );

  const scheduleRecoveryRetry = useCallback(
    (params: {
      trigger: AuthSyncTrigger;
      failureKind: AuthFailureKind;
      handshakeId?: string;
    }) => {
      if (!isRecoveryTrigger(params.trigger) || !nativeAuth.hasNativeSession) {
        return;
      }

      const decision = getRecoveryRetryDecision({
        currentAttempt: recoveryRetryAttemptRef.current,
        failureKind: params.failureKind,
      });

      if (!decision.shouldRetry) {
        dispatchBridge({
          type: "RECOVERY_EXHAUSTED",
          failureKind: params.failureKind,
        });
        logInternal("recovery_terminal_failure", {
          trigger: params.trigger,
          failureKind: params.failureKind,
          reason: decision.reason,
          attempts: recoveryRetryAttemptRef.current,
        });
        const terminalFailureKind =
          decision.reason === "retry_budget_exhausted"
            ? AUTH_BRIDGE_FAILURE_KINDS.refreshRebridgeExhausted
            : AUTH_BRIDGE_FAILURE_KINDS.refreshRebridgeFailed;
        captureAuthBridgeError(new Error(terminalFailureKind), {
          authStage: "failed",
          failureKind: terminalFailureKind,
          platform: Platform.OS,
          handshakeId: params.handshakeId,
        });
        void forceReauthenticate(
          params.failureKind,
          `recovery_exhausted:${decision.reason}`
        );
        return;
      }

      recoveryRetryAttemptRef.current = decision.nextAttempt;
      dispatchBridge({
        type: "RECOVERY_RETRY_SCHEDULED",
        attempt: decision.nextAttempt,
      });
      logInternal("recovery_retry_scheduled", {
        attempt: decision.nextAttempt,
        delayMs: decision.delayMs,
        trigger: params.trigger,
        failureKind: params.failureKind,
      });

      clearRecoveryRetryTimer();
      recoveryRetryTimerRef.current = setTimeout(() => {
        void runBridgeHandshakeRef.current?.("desync_recovery");
      }, decision.delayMs);
    },
    [clearRecoveryRetryTimer, forceReauthenticate, nativeAuth.hasNativeSession]
  );

  const failBridgeSync = useCallback(
    (
      trigger: AuthSyncTrigger,
      failureKind: AuthFailureKind,
      error?: unknown,
      metadata?: {
        handshakeId?: string;
        reasonCode?: string;
      }
    ) => {
      bridgeInFlightRef.current = false;
      clearBridgeWebEventTimer();
      activeBridgeIdentityRef.current = null;
      setWebAppUrl("");
      dispatchBridge({
        type: "SYNC_FAILED",
        trigger,
        failureKind,
      });
      logInternal("auth_bridge.handshake_failed", {
        trigger,
        failureKind,
        handshakeId: metadata?.handshakeId ?? "none",
        reasonCode: metadata?.reasonCode ?? "none",
      });
      sendAuthSyncStage("failed");
      captureAuthBridgeError(
        error ?? new Error("Auth bridge handshake failed"),
        {
          authStage: "failed",
          failureKind,
          platform: Platform.OS,
          handshakeId: metadata?.handshakeId,
        }
      );
      if (shouldForceLoginRequiredAfterFailure(trigger)) {
        void forceReauthenticate(
          failureKind,
          `terminal_failure:${failureKind}`
        );
        return;
      }

      scheduleRecoveryRetry({
        trigger,
        failureKind,
        handshakeId: metadata?.handshakeId,
      });
    },
    [
      clearBridgeWebEventTimer,
      forceReauthenticate,
      runtimeConfig,
      scheduleRecoveryRetry,
      sendAuthSyncStage,
    ]
  );

  const runBridgeHandshake = useCallback(
    async (trigger: AuthSyncTrigger) => {
      if (!runtimeConfig.ok) {
        return;
      }

      if (!nativeAuth.isLoaded || !nativeAuth.hasNativeSession) {
        return;
      }

      if (recoveryRetryTimerRef.current && trigger === "web_ready") {
        logInternal("auth_bridge.handshake_skipped_recovery_scheduled", {
          trigger,
          attempt: recoveryRetryAttemptRef.current,
        });
        return;
      }

      if (!canStartBridgeSync(bridgeState) || bridgeInFlightRef.current) {
        logInternal("auth_bridge.handshake_skipped_in_flight", {
          trigger,
        });
        return;
      }

      clearRecoveryRetryTimer();
      bridgeInFlightRef.current = true;
      webStuckRecoveryInFlightRef.current = false;
      const handshakeId = createHandshakeId(trigger);
      dispatchBridge({
        type: "SYNC_STARTED",
        trigger,
      });
      sendAuthSyncStage("requesting_ticket");
      if (!appOpenAuthAttemptLoggedRef.current) {
        appOpenAuthAttemptLoggedRef.current = true;
        logInternal("auth_bridge.app_open_auth_attempt", {
          trigger,
        });
      }
      logInternal("auth_bridge.handshake_started", {
        trigger,
        handshakeId,
      });

      try {
        const bridgeToken = await withTimeout(
          nativeAuth.requestBridgeToken(),
          HANDSHAKE_STEP_TIMEOUT_MS,
          "bridge_token"
        );
        if (!bridgeToken) {
          failBridgeSync(
            trigger,
            "auth_denied",
            new Error("bridge_token_unavailable"),
            {
              handshakeId,
            }
          );
          return;
        }

        logInternal("ticket_requested", {
          handshakeId,
        });
        logInternal("auth_bridge.ticket_request_mode", {
          mode: "bearer_token",
          handshakeId,
        });

        const bridgeResponse = await withTimeout(
          requestBridgeTicket({
            webAppUrl: runtimeConfig.webAppUrl,
            bearerToken: bridgeToken,
            handshakeId,
          }),
          HANDSHAKE_STEP_TIMEOUT_MS,
          "bridge_ticket"
        );

        if (!bridgeResponse.ok) {
          logInternal("auth_bridge.bridge_ticket_failed", {
            errorCode: bridgeResponse.errorCode,
            status: bridgeResponse.status,
            handshakeId,
          });
          const failureKind = mapBridgeRouteErrorToFailureKind(
            bridgeResponse.errorCode
          );
          failBridgeSync(
            trigger,
            failureKind,
            new Error(`bridge_ticket_${bridgeResponse.errorCode}`),
            {
              handshakeId,
            }
          );
          return;
        }

        activeBridgeIdentityRef.current = {
          handshakeId,
          expectedClerkId: bridgeResponse.expectedClerkId,
          expectedEmail: bridgeResponse.expectedEmail,
        };
        void hmacForTelemetry(bridgeResponse.expectedClerkId).then(
          expectedClerkIdHash => {
            logInternal("auth_bridge.identity_expected", {
              handshakeId,
              expectedClerkIdHash,
            });
          }
        );

        dispatchBridge({
          type: "SYNC_BRIDGING",
          trigger,
        });

        const normalizedBridgeUrl = normalizeBridgeUrlForDevice(
          bridgeResponse.bridgeUrl,
          runtimeConfig.webAppUrl
        );
        if (normalizedBridgeUrl !== bridgeResponse.bridgeUrl) {
          logInternal("bridge_navigation_origin_normalized", {
            handshakeId,
            fromHost: (() => {
              try {
                return new URL(bridgeResponse.bridgeUrl).host;
              } catch {
                return "invalid";
              }
            })(),
            toHost: (() => {
              try {
                return new URL(normalizedBridgeUrl).host;
              } catch {
                return "invalid";
              }
            })(),
          });
        }

        sendAuthSyncStage("bridging");
        setWebAppUrl(withHandshakeId(normalizedBridgeUrl, handshakeId));

        logInternal("bridge_navigation", {
          handshakeId,
        });
        const scheduleWebEventTimeout = () => {
          clearBridgeWebEventTimer();
          bridgeWebEventTimerRef.current = setTimeout(() => {
            const currentState = bridgeStateRef.current;
            if (
              currentState.stage !== "bridging" ||
              !hasNativeSessionRef.current ||
              !bridgeInFlightRef.current
            ) {
              return;
            }

            logInternal("auth_bridge.web_event_timeout", {
              handshakeId,
              timeoutMs: BRIDGE_WEB_EVENT_TIMEOUT_MS,
            });
            bridgePageLoadedResetRef.current = null;
            failBridgeSync(
              trigger,
              "network_error",
              new Error("web_event_timeout"),
              {
                handshakeId,
                reasonCode: "web_event_timeout",
              }
            );
          }, BRIDGE_WEB_EVENT_TIMEOUT_MS);
        };

        scheduleWebEventTimeout();
        // When the page finishes loading (including Clerk handshake redirects),
        // restart the timeout so the page has a full window to emit web.ready.
        bridgePageLoadedResetRef.current = () => {
          if (
            bridgeStateRef.current.stage === "bridging" &&
            bridgeInFlightRef.current
          ) {
            scheduleWebEventTimeout();
          }
        };
      } catch (error) {
        const failureKind: AuthFailureKind =
          error instanceof Error && error.message.includes("timeout")
            ? "network_error"
            : "internal_error";

        failBridgeSync(trigger, failureKind, error, {
          handshakeId,
        });
      }
    },
    [
      bridgeState,
      clearBridgeWebEventTimer,
      clearRecoveryRetryTimer,
      failBridgeSync,
      nativeAuth,
      runtimeConfig,
      sendAuthSyncStage,
      withTimeout,
    ]
  );

  useEffect(() => {
    runBridgeHandshakeRef.current = runBridgeHandshake;
  }, [runBridgeHandshake]);

  useEffect(() => {
    return () => {
      clearRecoveryRetryTimer();
      clearBridgeWebEventTimer();
      clearPendingDesyncTimer();
    };
  }, [
    clearBridgeWebEventTimer,
    clearPendingDesyncTimer,
    clearRecoveryRetryTimer,
  ]);

  useEffect(() => {
    if (runtimeConfig.ok) {
      logInternal("bootstrap.runtime_ready", {
        profile: runtimeConfig.profile,
        host: runtimeConfig.sanitizedHost,
        release: runtimeConfig.isReleaseBuild,
      });
      return;
    }

    captureWrapperError(new Error(runtimeConfig.logMessage), {
      stage: "bootstrap",
      reason: runtimeConfig.reason,
      profile: runtimeConfig.profile,
      host: runtimeConfig.sanitizedHost,
      attempt: bootstrapAttempt + 1,
    });

    logInternal("bootstrap.runtime_failed", {
      reason: runtimeConfig.reason,
      profile: runtimeConfig.profile,
      host: runtimeConfig.sanitizedHost,
      attempt: bootstrapAttempt + 1,
    });
  }, [bootstrapAttempt, runtimeConfig]);

  useEffect(() => {
    if (!runtimeConfig.ok) {
      return;
    }

    logInternal("auth_bridge.runtime_context", {
      profile: runtimeConfig.profile,
      bundleId: runtimeBundleId,
      scheme: runtimeScheme,
      clerkInstanceHost: runtimeClerkInstanceHost,
      publishableKeyPrefix: runtimePublishableKeyPrefix,
      selectedRedirectUrl: runtimeSelectedRedirectUrl,
      nativeRedirectMode: runtimeNativeRedirectMode,
    });

    if (
      runtimeConfig.profile === "production" &&
      runtimeNativeRedirectMode !== "strict"
    ) {
      const diagnosticDebugId = `bootstrap-${Date.now().toString(36)}`;
      setNativeSignInError(
        "Configuração inválida do login nativo. Verifique o build e tente novamente."
      );
      setNativeSignInDiagnostic({
        debugId: diagnosticDebugId,
        provider: "google",
        profile: runtimeConfig.profile,
        nativeRedirectMode: runtimeNativeRedirectMode,
        errorClass: "unexpected_error",
        redirectCandidateIndex: 1,
        selectedRedirectUrl: runtimeSelectedRedirectUrl,
        clerkInstanceHost: runtimeClerkInstanceHost,
        publishableKeyPrefix: runtimePublishableKeyPrefix,
        bundleId: runtimeBundleId,
        scheme: runtimeScheme,
        redirectUrl: runtimeSelectedRedirectUrl,
        redirectUrlCandidates: [runtimeSelectedRedirectUrl],
        authSessionType: "none",
        clerkErrorCode: "none",
        hasCreatedSessionId: false,
        hasSetActive: false,
        outcome: "failed",
        message:
          "Strict native redirect mode required in production, but variants mode was selected.",
        timestamp: new Date().toISOString(),
      });
      captureWrapperError(
        new Error("Strict native redirect mode required for production."),
        {
          stage: "bootstrap",
          reason: "invalid_native_redirect_mode",
          profile: runtimeConfig.profile,
          host: runtimeConfig.sanitizedHost,
          attempt: bootstrapAttempt + 1,
        }
      );
    }

    logInternal("init", {
      hasNativeSession: nativeAuth.hasNativeSession,
    });
  }, [
    bootstrapAttempt,
    nativeAuth.hasNativeSession,
    runtimeBundleId,
    runtimeClerkInstanceHost,
    runtimeConfig,
    runtimeNativeRedirectMode,
    runtimePublishableKeyPrefix,
    runtimeScheme,
    runtimeSelectedRedirectUrl,
  ]);

  useEffect(() => {
    if (!runtimeConfig.ok) {
      return;
    }

    const onAppStateChange = (state: AppStateStatus) => {
      const lifecycleState =
        state === "active"
          ? "active"
          : state === "inactive"
            ? "inactive"
            : "background";

      sendNativeEvent({
        version: BRIDGE_PROTOCOL_VERSION,
        type: "native.app_lifecycle",
        payload: {
          state: lifecycleState,
          at: new Date().toISOString(),
        },
      });

      const previousState = lastAppStateRef.current;
      lastAppStateRef.current = state;

      const movedToForeground =
        lifecycleState === "active" && previousState !== "active";
      if (!movedToForeground) {
        return;
      }

      const currentBridgeState = bridgeStateRef.current;
      const nowMs = Date.now();
      const refreshCheck = shouldRunForegroundRefresh({
        hasNativeSession: hasNativeSessionRef.current,
        inFlight: currentBridgeState.inFlight || bridgeInFlightRef.current,
        lastKnownWebAuthenticated: lastWebAuthStateRef.current.isAuthenticated,
        lastSyncedAt: currentBridgeState.lastSyncedAt,
        nowMs,
        minIntervalMs: BRIDGE_FOREGROUND_REFRESH_MIN_INTERVAL_MS,
      });

      if (!refreshCheck.shouldRun) {
        logInternal("refresh_check_skipped", {
          reason: refreshCheck.reason,
          stage: currentBridgeState.stage,
        });
        return;
      }

      logInternal("refresh_check_started", {
        reason: refreshCheck.reason,
        stage: currentBridgeState.stage,
        lastSyncedAt: currentBridgeState.lastSyncedAt ?? 0,
      });
      void runBridgeHandshakeRef.current?.("foreground_refresh");
    };

    const subscription = AppState.addEventListener("change", onAppStateChange);

    return () => {
      subscription.remove();
    };
  }, [runtimeConfig, sendNativeEvent]);

  const handleConsentCallbackDeepLink = useCallback(
    async (incomingUrl: string, origin: "initial_url" | "runtime_url") => {
      if (!runtimeConfig.ok) {
        return;
      }

      const parsedCallback = parseConsentCallbackDeepLink(
        incomingUrl,
        runtimeConfig.webAppUrl
      );

      if (!parsedCallback.isConsentCallback) {
        return;
      }

      logInternal("deep_link_opened", {
        origin,
        route: parsedCallback.route,
        outcome: parsedCallback.outcome,
        callbackKeyHash: parsedCallback.callbackKeyHash ?? "none",
      });
      logInternal("callback_received", {
        route: parsedCallback.route,
        outcome: parsedCallback.outcome,
        callbackKeyHash: parsedCallback.callbackKeyHash ?? "none",
      });

      if (!parsedCallback.callbackKey || !parsedCallback.callbackKeyHash) {
        captureOpenFinanceConsentError(
          new Error("invalid_callback_key_for_resume"),
          {
            stage: "callback_received",
            outcome: "provider_error",
            route: parsedCallback.route,
            reason: "missing_consent_id_or_state",
          }
        );
        logInternal("resume_failed", {
          route: parsedCallback.route,
          outcome: "provider_error",
          callbackKeyHash: "none",
          reason: "missing_consent_id_or_state",
        });
        setWebAppUrl(
          buildConsentDestinationUrl({
            runtimeWebAppUrl: runtimeConfig.webAppUrl,
            outcome: "provider_error",
          })
        );
        return;
      }

      if (consentResumeInFlightRef.current) {
        logInternal("resume_deduped", {
          route: parsedCallback.route,
          outcome: parsedCallback.outcome,
          callbackKeyHash: parsedCallback.callbackKeyHash,
          reason: "resume_in_flight",
        });
        return;
      }

      consentResumeInFlightRef.current = true;
      logInternal("resume_started", {
        route: parsedCallback.route,
        outcome: parsedCallback.outcome,
        callbackKeyHash: parsedCallback.callbackKeyHash,
      });

      try {
        if (parsedCallback.outcome === "success" && !parsedCallback.resumeUrl) {
          captureOpenFinanceConsentError(
            new Error("unexpected_provider_callback_shape"),
            {
              stage: "resume_started",
              outcome: "provider_error",
              callbackKeyHash: parsedCallback.callbackKeyHash,
              route: parsedCallback.route,
              reason: "missing_resume_url",
            }
          );
        }

        const dedupeResult = await checkAndMarkProcessedCallbackKey({
          callbackKeyHash: parsedCallback.callbackKeyHash,
        });

        if (dedupeResult.isDuplicate) {
          logInternal("resume_deduped", {
            route: parsedCallback.route,
            outcome: parsedCallback.outcome,
            callbackKeyHash: parsedCallback.callbackKeyHash,
            dedupeEntries: dedupeResult.entryCount,
          });
          setWebAppUrl(
            buildConsentDestinationUrl({
              runtimeWebAppUrl: runtimeConfig.webAppUrl,
              outcome: parsedCallback.outcome,
              resumeUrl: parsedCallback.resumeUrl,
              deduped: true,
            })
          );
          return;
        }

        const destinationUrl = buildConsentDestinationUrl({
          runtimeWebAppUrl: runtimeConfig.webAppUrl,
          outcome: parsedCallback.outcome,
          resumeUrl: parsedCallback.resumeUrl,
        });
        setWebAppUrl(destinationUrl);
        logInternal("resume_completed", {
          route: parsedCallback.route,
          outcome: parsedCallback.outcome,
          callbackKeyHash: parsedCallback.callbackKeyHash,
        });
      } catch (error) {
        captureOpenFinanceConsentError(error, {
          stage: "resume_failed",
          outcome: parsedCallback.outcome,
          callbackKeyHash: parsedCallback.callbackKeyHash,
          route: parsedCallback.route,
          reason: "resume_or_dedupe_failure",
        });
        logInternal("resume_failed", {
          route: parsedCallback.route,
          outcome: parsedCallback.outcome,
          callbackKeyHash: parsedCallback.callbackKeyHash,
          reason: "resume_or_dedupe_failure",
        });
        setWebAppUrl(
          buildConsentDestinationUrl({
            runtimeWebAppUrl: runtimeConfig.webAppUrl,
            outcome: "provider_error",
          })
        );
      } finally {
        consentResumeInFlightRef.current = false;
      }
    },
    [runtimeConfig]
  );

  const captureAndFailIdentityMismatch = useCallback(
    async (params: {
      handshakeId?: string;
      expectedClerkId?: string;
      resolvedClerkId?: string;
      reason: string;
    }) => {
      const [expectedClerkIdHash, resolvedClerkIdHash] = await Promise.all([
        hmacForTelemetry(params.expectedClerkId),
        hmacForTelemetry(params.resolvedClerkId),
      ]);
      logInternal("auth_bridge.identity_mismatch_detected", {
        handshakeId: params.handshakeId ?? "none",
        expectedClerkIdHash,
        resolvedClerkIdHash,
        reason: params.reason,
      });
      captureAuthIdentityMismatch(new Error("mobile_auth_identity_mismatch"), {
        platform: Platform.OS,
        profile: runtimeConfig.ok ? runtimeConfig.profile : "unknown",
        handshakeId: params.handshakeId,
        expectedClerkIdHash,
        resolvedClerkIdHash,
      });
      void forceReauthenticate(
        "identity_mismatch",
        `identity_mismatch:${params.reason}`
      );
    },
    [forceReauthenticate, runtimeConfig]
  );

  useEffect(() => {
    if (!runtimeConfig.ok) {
      return;
    }

    const processInitialUrl = async () => {
      try {
        const initialUrl = await Linking.getInitialURL();
        if (!initialUrl) {
          return;
        }
        await handleConsentCallbackDeepLink(initialUrl, "initial_url");
      } catch (error) {
        captureOpenFinanceConsentError(error, {
          stage: "callback_received",
          outcome: "unknown",
          reason: "initial_url_processing_failed",
        });
      }
    };

    void processInitialUrl();

    const subscription = Linking.addEventListener("url", event => {
      void handleConsentCallbackDeepLink(event.url, "runtime_url");
    });

    return () => {
      subscription.remove();
    };
  }, [handleConsentCallbackDeepLink, runtimeConfig]);

  const handleWebEvent = useCallback(
    async (event: BridgeEventFromWeb) => {
      logInternal("bridge.web_event_received", {
        type: event.type,
        version: event.version,
      });

      switch (event.type) {
        case "web.ready":
          sendNativeEvent({
            version: BRIDGE_PROTOCOL_VERSION,
            type: "native.session_hint",
            payload: {
              hasNativeSession: nativeAuth.hasNativeSession,
            },
          });
          reemitAuthSyncStageToWeb("web_ready");

          if (!nativeAuth.isLoaded || !nativeAuth.hasNativeSession) {
            logInternal("auth_bridge.web_ready_skipped", {
              reason: "no_native_session",
              stage: bridgeState.stage,
            });
            break;
          }

          if (bridgeState.stage === "synced") {
            logInternal("auth_bridge.web_ready_skipped", {
              reason: "already_synced",
              stage: bridgeState.stage,
            });
            break;
          }

          if (bridgeState.inFlight || bridgeInFlightRef.current) {
            logInternal("auth_bridge.web_ready_skipped", {
              reason: "in_flight",
              stage: bridgeState.stage,
            });
            break;
          }

          if (bridgeState.stage !== "idle" && bridgeState.stage !== "failed") {
            logInternal("auth_bridge.web_ready_skipped", {
              reason: "stage_not_retryable",
              stage: bridgeState.stage,
            });
            break;
          }

          await runBridgeHandshake("web_ready");
          break;
        case "web.open_finance_consent_start": {
          const callbackKey = buildCallbackKey(
            event.payload.correlation?.consentId,
            event.payload.correlation?.state
          );
          const callbackKeyHash = callbackKey
            ? hashCallbackKey(callbackKey)
            : undefined;
          const route =
            event.payload.correlation?.callbackPath ??
            OPEN_FINANCE_CALLBACK_PATH;

          logInternal("consent_start", {
            route,
            callbackKeyHash: callbackKeyHash ?? "none",
          });

          try {
            await WebBrowser.openBrowserAsync(event.payload.authorizationUrl);
          } catch (error) {
            captureOpenFinanceConsentError(error, {
              stage: "consent_start",
              outcome: "provider_error",
              callbackKeyHash,
              route,
              reason: "system_browser_open_failed",
            });
            logInternal("resume_failed", {
              route,
              outcome: "provider_error",
              callbackKeyHash: callbackKeyHash ?? "none",
              reason: "system_browser_open_failed",
            });
          }
          break;
        }
        case "web.app_stuck": {
          if (webStuckRecoveryInFlightRef.current) {
            logInternal("auth_bridge.web_app_stuck_ignored_duplicate", {
              stage: bridgeState.stage,
              trigger: bridgeState.lastTrigger ?? "none",
            });
            break;
          }
          webStuckRecoveryInFlightRef.current = true;
          bridgeInFlightRef.current = false;
          recoveryRetryAttemptRef.current = 0;
          recoverFromWebAppStuck({
            clearRecoveryRetryTimer,
            clearBridgeWebEventTimer,
            dispatchBridge,
            setWebAppUrl,
            trigger: bridgeState.lastTrigger ?? "web_ready",
            reason: event.payload.reason,
          });
          sendAuthSyncStage("failed");
          break;
        }
        case "web.bridge_result":
          logInternal("bridge.web_bridge_result", {
            status: event.payload.status,
            reasonCode: event.payload.reasonCode ?? "none",
            handshakeId: event.payload.handshakeId ?? "none",
          });

          if (event.payload.status === "success") {
            const expectedIdentity = activeBridgeIdentityRef.current;
            // `needs_setup` means the WebView is heading to /welcome because
            // the Clerk session is fresh and the DB User row hasn't been
            // provisioned yet — `useAuth().userId` is not yet stable inside
            // the bridge page at this point, so resolvedClerkId arrives empty
            // by design. Identity will be enforced on the next handshake
            // after /api/users/setup creates the row.
            const skipIdentityCheck =
              event.payload.reasonCode === "needs_setup";
            const identityMatch = skipIdentityCheck
              ? ({ ok: true } as const)
              : compareBridgeIdentity({
                  expectedClerkId:
                    event.payload.expectedClerkId ??
                    expectedIdentity?.expectedClerkId,
                  resolvedClerkId: event.payload.resolvedClerkId,
                });
            if (!identityMatch.ok) {
              void captureAndFailIdentityMismatch({
                handshakeId:
                  event.payload.handshakeId ?? expectedIdentity?.handshakeId,
                expectedClerkId:
                  event.payload.expectedClerkId ??
                  expectedIdentity?.expectedClerkId,
                resolvedClerkId: event.payload.resolvedClerkId,
                reason: identityMatch.reason,
              });
              break;
            }

            webStuckRecoveryInFlightRef.current = false;
            bridgeInFlightRef.current = false;
            recoveryRetryAttemptRef.current = 0;
            clearRecoveryRetryTimer();
            clearBridgeWebEventTimer();
            if (event.payload.handshakeId) {
              lastSuccessfulBridgeResultHandshakeRef.current =
                event.payload.handshakeId;
            }
            activeBridgeIdentityRef.current = null;
            dispatchBridge({
              type: "SYNC_COMPLETED",
              trigger: bridgeState.lastTrigger ?? "initial",
              at: Date.now(),
            });
            if (!authSuccessLatencyLoggedRef.current) {
              authSuccessLatencyLoggedRef.current = true;
              logInternal("auth_bridge.auth_success_latency", {
                elapsedMs: Date.now() - appOpenAtMsRef.current,
              });
            }
            sendAuthSyncStage("synced");
            logInternal("web_bridge_result_success");
            break;
          }

          if (bridgeState.stage === "synced") {
            logInternal("bridge.web_bridge_result_ignored_after_sync", {
              reasonCode: event.payload.reasonCode ?? "none",
              handshakeId: event.payload.handshakeId ?? "none",
            });
            break;
          }

          if (
            event.payload.handshakeId &&
            event.payload.handshakeId ===
              lastSuccessfulBridgeResultHandshakeRef.current
          ) {
            logInternal("bridge.web_bridge_result_ignored_stale_failure", {
              reasonCode: event.payload.reasonCode ?? "none",
              handshakeId: event.payload.handshakeId,
            });
            break;
          }

          if (event.payload.reasonCode === "retry_requested") {
            void runBridgeHandshake("desync_recovery");
            break;
          }

          if (event.payload.reasonCode === "reauth_requested") {
            await forceReauthenticate(
              "bridge_reauth_requested",
              "web_bridge_result_reauth_requested"
            );
            break;
          }

          if (event.payload.reasonCode === "identity_mismatch") {
            const expectedIdentity = activeBridgeIdentityRef.current;
            void captureAndFailIdentityMismatch({
              handshakeId:
                event.payload.handshakeId ?? expectedIdentity?.handshakeId,
              expectedClerkId:
                event.payload.expectedClerkId ??
                expectedIdentity?.expectedClerkId,
              resolvedClerkId: event.payload.resolvedClerkId,
              reason: "web_bridge_result_identity_mismatch",
            });
            break;
          }

          failBridgeSync(
            bridgeState.lastTrigger ?? "web_ready",
            mapWebBridgeReasonToFailureKind(event.payload.reasonCode),
            new Error(
              `web_bridge_result_${event.payload.reasonCode ?? "unknown"}`
            ),
            {
              handshakeId: event.payload.handshakeId,
              reasonCode: event.payload.reasonCode,
            }
          );
          break;
        case "web.logout_intent":
          logInternal("logout_sync_started", {
            reason: event.payload.reason ?? "unspecified",
          });
          clearPendingDesyncTimer();
          try {
            clearRecoveryRetryTimer();
            recoveryRetryAttemptRef.current = 0;
            await nativeAuth.signOutNative();
            try {
              await webAppRef.current?.clearWebViewSession?.();
            } catch (clearError) {
              logInternal("logout_clear_webview_failed", {
                errorClass:
                  clearError instanceof Error ? clearError.name : "unknown",
              });
            }
            dispatchBridge({
              type: "NATIVE_SESSION_UPDATED",
              hasNativeSession: false,
            });
            sendNativeEvent({
              version: BRIDGE_PROTOCOL_VERSION,
              type: "native.session_hint",
              payload: {
                hasNativeSession: false,
              },
            });
            setWebAppUrl(
              runtimeConfig.ok
                ? nativeAuth.supportsNativeSignIn
                  ? ""
                  : runtimeConfig.webAppUrl
                : webAppUrl
            );
            logInternal("logout_sync_done");
          } catch (error) {
            captureAuthBridgeError(error, {
              authStage: "failed",
              failureKind: "logout_sync_failed",
              platform: Platform.OS,
            });
            logInternal("logout_sync_failed");
          }
          break;
        case "web.auth_state": {
          const nowMs = Date.now();
          const shouldIgnoreEvent = shouldIgnoreWebAuthStateEvent({
            incomingAuthenticated: event.payload.isAuthenticated,
            previousAuthenticated: lastWebAuthStateRef.current.isAuthenticated,
            previousAt: lastWebAuthStateRef.current.at,
            nowMs,
            dedupeWindowMs: BRIDGE_AUTH_EVENT_DEDUPE_WINDOW_MS,
          });

          if (shouldIgnoreEvent) {
            logInternal("auth_bridge.web_auth_state_deduped", {
              authenticated: event.payload.isAuthenticated,
            });
            break;
          }

          lastWebAuthStateRef.current = {
            isAuthenticated: event.payload.isAuthenticated,
            at: nowMs,
          };

          logInternal("bridge.web_auth_state", {
            authenticated: event.payload.isAuthenticated,
            hasClerkId: Boolean(event.payload.clerkId),
          });
          if (event.payload.isAuthenticated) {
            const expectedIdentity = activeBridgeIdentityRef.current;
            const identityMatch = canAcceptAuthenticatedWebState({
              hasNativeSession: nativeAuth.hasNativeSession,
              expectedClerkId: expectedIdentity?.expectedClerkId,
              resolvedClerkId: event.payload.clerkId,
            });
            if (!identityMatch.ok) {
              logInternal("auth_bridge.web_auth_state_waiting_for_identity", {
                reason: identityMatch.reason,
                stage: bridgeState.stage,
              });
              if (identityMatch.reason === "mismatch") {
                void captureAndFailIdentityMismatch({
                  handshakeId: expectedIdentity?.handshakeId,
                  expectedClerkId: expectedIdentity?.expectedClerkId,
                  resolvedClerkId: event.payload.clerkId,
                  reason: "web_auth_state_identity_mismatch",
                });
              }
              break;
            }

            webStuckRecoveryInFlightRef.current = false;
            bridgeInFlightRef.current = false;
            recoveryRetryAttemptRef.current = 0;
            clearRecoveryRetryTimer();
            clearBridgeWebEventTimer();
            activeBridgeIdentityRef.current = null;
            dispatchBridge({
              type: "SYNC_COMPLETED",
              trigger: bridgeState.lastTrigger ?? "initial",
              at: nowMs,
            });
            if (!authSuccessLatencyLoggedRef.current) {
              authSuccessLatencyLoggedRef.current = true;
              logInternal("auth_bridge.auth_success_latency", {
                elapsedMs: nowMs - appOpenAtMsRef.current,
              });
            }
            sendAuthSyncStage("synced");
            logInternal("web_authenticated");
            if (isRecoveryTrigger(bridgeState.lastTrigger ?? "initial")) {
              logInternal("recovery_success", {
                trigger: bridgeState.lastTrigger ?? "initial",
              });
            }
            break;
          }

          if (nativeAuth.hasNativeSession) {
            // Defer desync detection: during delete-account/logout the web emits
            // `web.auth_state=false` slightly before `web.logout_intent`. The
            // grace window lets the logout_intent handler clear the native
            // session first, which then short-circuits this timer.
            clearPendingDesyncTimer();
            const stageSnapshot = bridgeState.stage;
            const lastTriggerSnapshot = bridgeState.lastTrigger ?? "none";
            pendingDesyncTimerRef.current = setTimeout(() => {
              pendingDesyncTimerRef.current = null;
              if (!hasNativeSessionRef.current) {
                logInternal("auth_bridge.desync_grace_resolved", {
                  reason: "native_session_cleared",
                });
                return;
              }
              logInternal("session_desync_detected", {
                stage: stageSnapshot,
                lastTrigger: lastTriggerSnapshot,
              });
              captureAuthBridgeError(
                new Error(AUTH_BRIDGE_FAILURE_KINDS.sessionDesyncDetected),
                {
                  authStage: "failed",
                  failureKind: AUTH_BRIDGE_FAILURE_KINDS.sessionDesyncDetected,
                  platform: Platform.OS,
                }
              );
              void runBridgeHandshakeRef.current?.("desync_recovery");
            }, LOGOUT_DESYNC_GRACE_MS);
            break;
          }

          dispatchBridge({
            type: "NATIVE_SESSION_UPDATED",
            hasNativeSession: false,
          });
          setWebAppUrl("");
          setNativeSignInError(null);
          logInternal("auth_bridge.web_logged_out_no_native_session");
          break;
        }
      }
    },
    [
      clearBridgeWebEventTimer,
      clearPendingDesyncTimer,
      clearRecoveryRetryTimer,
      bridgeState.inFlight,
      bridgeState.lastTrigger,
      bridgeState.stage,
      captureAndFailIdentityMismatch,
      failBridgeSync,
      forceReauthenticate,
      nativeAuth,
      runBridgeHandshake,
      runtimeConfig,
      sendAuthSyncStage,
      sendNativeEvent,
      reemitAuthSyncStageToWeb,
      webAppUrl,
    ]
  );

  useEffect(() => {
    if (!runtimeConfig.ok) {
      return;
    }

    if (!nativeAuth.isLoaded || !nativeAuth.hasNativeSession) {
      return;
    }

    if (bridgeState.stage !== "idle") {
      return;
    }

    if (initialHandshakeRequestedRef.current) {
      return;
    }

    initialHandshakeRequestedRef.current = true;
    void runBridgeHandshake("initial");
  }, [bridgeState.stage, nativeAuth, runBridgeHandshake, runtimeConfig]);

  const hideSplashOnce = useCallback(() => {
    if (splashHiddenRef.current) {
      return;
    }
    splashHiddenRef.current = true;
    void SplashScreen.hideAsync().catch(error => {
      logInternal("splash.hide_failed", {
        errorClass: error instanceof Error ? error.name : "unknown",
      });
    });
  }, []);

  useEffect(() => {
    if (splashHiddenRef.current) {
      return;
    }

    const decision = decideSplashHideStrategy({
      runtimeConfigOk: runtimeConfig.ok,
      nativeAuthEnabled,
      shouldShowNativeSignIn,
      hasWebAppUrl: Boolean(webAppUrl),
    });

    if (decision === "wait") {
      return;
    }

    if (decision === "wait_for_webview") {
      const timer = setTimeout(() => {
        logInternal("splash.hide_fallback", {
          reason: "webview_load_end_timeout",
          timeoutMs: SPLASH_WEBVIEW_FALLBACK_MS,
          firstLoadDone: webAppFirstLoadDoneRef.current,
        });
        hideSplashOnce();
      }, SPLASH_WEBVIEW_FALLBACK_MS);
      return () => {
        clearTimeout(timer);
      };
    }

    hideSplashOnce();
  }, [
    hideSplashOnce,
    nativeAuthEnabled,
    runtimeConfig.ok,
    shouldShowNativeSignIn,
    webAppUrl,
  ]);

  const resolvedWebAppUrlForSplash = nativeAuthEnabled
    ? webAppUrl
    : webAppUrl || (runtimeConfig.ok ? runtimeConfig.webAppUrl : undefined);

  const handleWebAppFirstLoadEnd = useCallback(
    (loadedUrl: string) => {
      if (webAppFirstLoadDoneRef.current) {
        return;
      }
      if (!urlOriginMatches(loadedUrl, resolvedWebAppUrlForSplash)) {
        return;
      }
      webAppFirstLoadDoneRef.current = true;
      hideSplashOnce();
    },
    [hideSplashOnce, resolvedWebAppUrlForSplash]
  );

  const handleRetryBootstrap = useCallback(() => {
    setBootstrapAttempt(prev => prev + 1);
  }, []);

  if (!runtimeConfig.ok) {
    return (
      <>
        <StatusBar style="dark" />
        <BootFailureScreen
          failure={runtimeConfig}
          onRetry={handleRetryBootstrap}
        />
      </>
    );
  }

  if (shouldShowNativeSignInLoading) {
    return (
      <>
        <StatusBar style="dark" />
        <View style={styles.fullscreen} />
      </>
    );
  }

  if (shouldShowNativeSignIn) {
    return (
      <>
        <StatusBar style="dark" />
        <NativeSignInScreen
          isSubmitting={isNativeSignInSubmitting}
          submittingProvider={submittingSignInProvider}
          errorMessage={nativeSignInError}
          diagnostic={nativeSignInDiagnostic}
          runtimeProfile={runtimeConfig.profile}
          runtimeWebAppHost={runtimeConfig.sanitizedHost}
          runtimeBundleId={runtimeBundleId}
          runtimeScheme={runtimeScheme}
          runtimeClerkInstanceHost={runtimeClerkInstanceHost}
          runtimeSelectedRedirectUrl={runtimeSelectedRedirectUrl}
          runtimePublishableKeyPrefix={runtimePublishableKeyPrefix}
          runtimeNativeRedirectMode={runtimeNativeRedirectMode}
          onSignIn={handleNativeSignIn}
        />
      </>
    );
  }

  const resolvedWebAppUrl = nativeAuthEnabled
    ? webAppUrl
    : webAppUrl || runtimeConfig.webAppUrl;

  return (
    <>
      <StatusBar style="dark" />
      <SafeAreaViewCtx style={styles.fullscreen} edges={["top"]}>
        <WebAppContainer
          ref={webAppRef}
          webAppUrl={resolvedWebAppUrl}
          onWebEvent={handleWebEvent}
          onBridgePageLoaded={() => bridgePageLoadedResetRef.current?.()}
          onFirstLoadEnd={handleWebAppFirstLoadEnd}
          onUnrecoverableError={error => {
            captureWrapperError(error, {
              stage: "webview",
              reason: "unrecoverable_error_state",
              profile: runtimeConfig.profile,
              host: runtimeConfig.sanitizedHost,
            });
            failBridgeSync(
              bridgeState.lastTrigger ?? "initial",
              "network_error",
              error,
              {
                reasonCode: "unrecoverable_error_state",
              }
            );
          }}
        />
      </SafeAreaViewCtx>
    </>
  );
}

const styles = StyleSheet.create({
  fullscreen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  title: {
    ...typography.title,
    color: colors.textPrimary,
    textAlign: "center",
  },
  message: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
  },
  retryButton: {
    marginTop: spacing.xs,
    borderRadius: 10,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.primary,
  },
  signInButton: {
    width: "100%",
    maxWidth: 360,
    alignItems: "center",
  },
  retryButtonText: {
    color: colors.onPrimary,
    ...typography.button,
  },
  signInErrorText: {
    color: colors.danger,
    ...typography.body,
    textAlign: "center",
  },
  signInDiagnosticBox: {
    width: "100%",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
    backgroundColor: colors.background,
  },
  signInDiagnosticTitle: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: "600",
  },
  signInDiagnosticText: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  disabledButton: {
    opacity: 0.7,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.textSecondary,
    ...typography.caption,
  },
  nativeSignInScreen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  nativeSignInHeader: {
    flex: 1,
    justifyContent: "flex-start",
    paddingTop: spacing.xxl,
    paddingHorizontal: spacing.xl,
  },
  nativeSignInLogoText: {
    fontSize: 52,
    lineHeight: 54,
    fontWeight: "700",
    color: colors.primary,
  },
  nativeSignInFooter: {
    width: "100%",
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    alignItems: "center",
    gap: spacing.md,
  },
  nativeSignInTitle: {
    ...typography.title,
    color: colors.textPrimary,
    textAlign: "center",
  },
  nativeSignInSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    maxWidth: 420,
  },
  nativeSignInButtonBase: {
    width: "100%",
    borderRadius: 10,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
  },
  nativeSignInGoogleButton: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nativeSignInAppleButton: {
    backgroundColor: colors.black,
    borderWidth: 1,
    borderColor: colors.black,
  },
  nativeSignInButtonsGroup: {
    width: "100%",
    marginTop: spacing.md,
    gap: spacing.md,
  },
  nativeSignInButtonContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  nativeSignInIcon: {
    width: 18,
    height: 18,
  },
  nativeSignInGoogleButtonText: {
    ...typography.button,
    color: colors.textPrimary,
  },
  nativeSignInAppleButtonText: {
    ...typography.button,
    color: colors.onPrimary,
  },
  nativeSignInPrivacyLink: {
    ...typography.caption,
    color: colors.textSecondary,
    textDecorationLine: "underline",
    textAlign: "center",
    marginTop: spacing.sm,
  },
});
