import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  AppState,
  type AppStateStatus,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";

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
  bridgeAuthSyncReducer,
  canStartBridgeSync,
  initialBridgeAuthSyncState,
  mapBridgeRouteErrorToFailureKind,
  type AuthFailureKind,
  type AuthSyncTrigger,
} from "./src/auth/bridge-orchestrator";
import { requestBridgeTicket } from "./src/auth/bridge-api";
import { type NativeSignInResult } from "./src/auth/native-sign-in";
import { MOBILE_COPY } from "./src/ui/copy";
import {
  WebAppContainer,
  type WebAppContainerHandle,
} from "./src/webview/web-app-container";
import {
  captureAuthBridgeError,
  captureWrapperError,
} from "./src/observability/sentry";
import { logInternal } from "./src/observability/internal-logger";
import { colors, spacing, typography } from "./src/theme";

const HANDSHAKE_STEP_TIMEOUT_MS = 15000;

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

function mapWebBridgeReasonToFailureKind(reasonCode?: string): AuthFailureKind {
  switch (reasonCode) {
    case "ticket_invalid":
      return "invalid_token";
    case "ticket_expired":
      return "auth_denied";
    case "clerk_unavailable":
      return "network_error";
    default:
      return "internal_error";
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
  isLoading,
  isSubmitting,
  errorMessage,
  onGoogleSignIn,
}: {
  isLoading: boolean;
  isSubmitting: boolean;
  errorMessage: string | null;
  onGoogleSignIn: () => void;
}) {
  return (
    <SafeAreaView style={styles.fullscreen}>
      <View style={styles.centered}>
        {isLoading ? (
          <>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.message}>
              {MOBILE_COPY.states.preparingAuth}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>{MOBILE_COPY.states.signInTitle}</Text>
            <Text style={styles.message}>
              {MOBILE_COPY.states.signInSubtitle}
            </Text>
            {errorMessage ? (
              <Text style={styles.signInErrorText}>{errorMessage}</Text>
            ) : null}
            <Pressable
              disabled={isSubmitting}
              onPress={onGoogleSignIn}
              style={[
                styles.retryButton,
                isSubmitting ? styles.disabledButton : undefined,
              ]}
            >
              <Text style={styles.retryButtonText}>
                {isSubmitting
                  ? MOBILE_COPY.states.loading
                  : MOBILE_COPY.actions.signInWithGoogle}
              </Text>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

function BridgeSyncScreen({
  isLoading,
  canReauthenticate,
  message,
  onRetry,
  onReauthenticate,
}: {
  isLoading: boolean;
  canReauthenticate: boolean;
  message: string;
  onRetry: () => void;
  onReauthenticate: () => void;
}) {
  return (
    <SafeAreaView style={styles.fullscreen}>
      <View style={styles.centered}>
        {isLoading ? (
          <>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.message}>
              {MOBILE_COPY.states.syncingSession}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>{message}</Text>
            <Pressable onPress={onRetry} style={styles.retryButton}>
              <Text style={styles.retryButtonText}>
                {MOBILE_COPY.actions.retryBridgeSync}
              </Text>
            </Pressable>
            {canReauthenticate ? (
              <Pressable onPress={onReauthenticate} style={styles.retryButton}>
                <Text style={styles.retryButtonText}>
                  {MOBILE_COPY.actions.signInAgain}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

export type NativeAuthBridgeAdapter = {
  supportsNativeSignIn: boolean;
  isLoaded: boolean;
  hasNativeSession: boolean;
  requestBridgeToken: () => Promise<string | null>;
  signOutNative: () => Promise<void>;
  signInWithGoogle: () => Promise<NativeSignInResult>;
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
  signInWithGoogle: async () => "failed",
};

export default function App({ nativeAuth = NOOP_NATIVE_AUTH }: AppProps) {
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const runtimeConfig = useMemo(
    () => createRuntimeConfig(),
    [bootstrapAttempt]
  );
  const webAppRef = useRef<WebAppContainerHandle | null>(null);
  const bridgeInFlightRef = useRef(false);
  const initialHandshakeRequestedRef = useRef(false);
  const [bridgeState, dispatchBridge] = useReducer(
    bridgeAuthSyncReducer,
    initialBridgeAuthSyncState
  );
  const [webAppUrl, setWebAppUrl] = useState<string>("");
  const [isNativeSignInSubmitting, setIsNativeSignInSubmitting] =
    useState(false);
  const [nativeSignInError, setNativeSignInError] = useState<string | null>(
    null
  );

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
    } else {
      setNativeSignInError(null);
    }
  }, [nativeAuth.hasNativeSession]);

  const handleNativeGoogleSignIn = useCallback(async () => {
    if (isNativeSignInSubmitting) {
      return;
    }

    setNativeSignInError(null);
    setIsNativeSignInSubmitting(true);
    logInternal("native_login_started");

    try {
      const result = await nativeAuth.signInWithGoogle();

      if (result === "success") {
        logInternal("native_login_success");
        return;
      }

      if (result === "cancelled") {
        logInternal("native_login_cancelled");
        return;
      }

      setNativeSignInError(MOBILE_COPY.errors.nativeSignInFailed);
      captureAuthBridgeError(new Error("Native Google sign-in failed"), {
        authStage: "failed",
        failureKind: "native_sign_in_failed",
        platform: Platform.OS,
      });
      logInternal("native_login_failed");
    } catch (error) {
      setNativeSignInError(MOBILE_COPY.errors.nativeSignInFailed);
      captureAuthBridgeError(error, {
        authStage: "failed",
        failureKind: "native_sign_in_failed",
        platform: Platform.OS,
      });
      logInternal("native_login_failed");
    } finally {
      setIsNativeSignInSubmitting(false);
    }
  }, [isNativeSignInSubmitting, nativeAuth]);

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
    },
    [sendAuthSyncStage]
  );

  const withTimeout = useCallback(
    async <T,>(promise: Promise<T>, timeoutMs: number, label: string) => {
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
    },
    []
  );

  const runBridgeHandshake = useCallback(
    async (trigger: AuthSyncTrigger) => {
      if (!runtimeConfig.ok) {
        return;
      }

      if (!nativeAuth.isLoaded || !nativeAuth.hasNativeSession) {
        return;
      }

      if (!canStartBridgeSync(bridgeState) || bridgeInFlightRef.current) {
        logInternal("auth_bridge.handshake_skipped_in_flight", {
          trigger,
        });
        return;
      }

      bridgeInFlightRef.current = true;
      const handshakeId = createHandshakeId(trigger);
      dispatchBridge({
        type: "SYNC_STARTED",
        trigger,
      });
      sendAuthSyncStage("requesting_ticket");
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
          mode: bridgeToken.startsWith("session:")
            ? "session_header"
            : "bearer_token",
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

        dispatchBridge({
          type: "SYNC_BRIDGING",
          trigger,
        });

        sendAuthSyncStage("bridging");
        setWebAppUrl(withHandshakeId(bridgeResponse.bridgeUrl, handshakeId));

        logInternal("bridge_navigation", {
          handshakeId,
        });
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
      failBridgeSync,
      nativeAuth,
      runtimeConfig,
      sendAuthSyncStage,
      withTimeout,
    ]
  );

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

    logInternal("init", {
      hasNativeSession: nativeAuth.hasNativeSession,
    });
  }, [runtimeConfig, nativeAuth.hasNativeSession]);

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
    };

    const subscription = AppState.addEventListener("change", onAppStateChange);

    return () => {
      subscription.remove();
    };
  }, [runtimeConfig, sendNativeEvent]);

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
        case "web.bridge_result":
          logInternal("bridge.web_bridge_result", {
            status: event.payload.status,
            reasonCode: event.payload.reasonCode ?? "none",
            handshakeId: event.payload.handshakeId ?? "none",
          });

          if (event.payload.status === "success") {
            break;
          }

          if (event.payload.reasonCode === "retry_requested") {
            void runBridgeHandshake("web_ready");
            break;
          }

          if (event.payload.reasonCode === "reauth_requested") {
            logInternal("auth_bridge.reauth_requested", {
              failureKind: "bridge_reauth_requested",
            });
            try {
              await nativeAuth.signOutNative();
            } catch {
              // Ignore sign-out failures and continue forcing the login gate.
            } finally {
              dispatchBridge({
                type: "NATIVE_SESSION_UPDATED",
                hasNativeSession: false,
              });
              setWebAppUrl("");
              setNativeSignInError(null);
            }
            break;
          }

          failBridgeSync(
            bridgeState.lastTrigger ?? "web_ready",
            mapWebBridgeReasonToFailureKind(event.payload.reasonCode),
            new Error(`web_bridge_result_${event.payload.reasonCode ?? "unknown"}`),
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
          try {
            await nativeAuth.signOutNative();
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
        case "web.auth_state":
          logInternal("bridge.web_auth_state", {
            authenticated: event.payload.isAuthenticated,
          });
          if (event.payload.isAuthenticated) {
            bridgeInFlightRef.current = false;
            dispatchBridge({
              type: "SYNC_COMPLETED",
              trigger: bridgeState.lastTrigger ?? "initial",
              at: Date.now(),
            });
            sendAuthSyncStage("synced");
            logInternal("web_authenticated");
          }
          break;
      }
    },
    [
      bridgeState.inFlight,
      bridgeState.lastTrigger,
      bridgeState.stage,
      nativeAuth,
      runBridgeHandshake,
      runtimeConfig,
      sendAuthSyncStage,
      sendNativeEvent,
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

  const handleRetryBootstrap = useCallback(() => {
    setBootstrapAttempt(prev => prev + 1);
  }, []);

  const handleRetryBridgeSync = useCallback(() => {
    logInternal("auth_bridge.retry_requested", {
      stage: bridgeState.stage,
      failureKind: bridgeState.failureKind ?? "none",
    });
    void runBridgeHandshake("initial");
  }, [bridgeState.failureKind, bridgeState.stage, runBridgeHandshake]);

  const handleReauthenticate = useCallback(async () => {
    logInternal("auth_bridge.reauth_requested", {
      failureKind: bridgeState.failureKind ?? "none",
    });
    try {
      await nativeAuth.signOutNative();
    } catch {
      // Ignore sign-out failures and continue forcing the login gate.
    } finally {
      dispatchBridge({
        type: "NATIVE_SESSION_UPDATED",
        hasNativeSession: false,
      });
      setWebAppUrl("");
      setNativeSignInError(null);
    }
  }, [bridgeState.failureKind, nativeAuth]);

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

  const shouldShowNativeSignInLoading =
    nativeAuth.supportsNativeSignIn && !nativeAuth.isLoaded;
  const shouldShowNativeSignIn =
    nativeAuth.supportsNativeSignIn &&
    nativeAuth.isLoaded &&
    !nativeAuth.hasNativeSession;
  const shouldShowBridgeSyncLoading =
    nativeAuth.supportsNativeSignIn &&
    nativeAuth.isLoaded &&
    nativeAuth.hasNativeSession &&
    !webAppUrl &&
    bridgeState.stage !== "failed";
  const shouldShowBridgeSyncFailed =
    nativeAuth.supportsNativeSignIn &&
    nativeAuth.isLoaded &&
    nativeAuth.hasNativeSession &&
    bridgeState.stage === "failed";
  const canReauthenticate = bridgeState.stage === "failed";
  const bridgeFailureMessage = canReauthenticate
    ? MOBILE_COPY.errors.bridgeSyncAuthFailed
    : MOBILE_COPY.errors.bridgeSyncFailed;

  if (shouldShowNativeSignInLoading || shouldShowNativeSignIn) {
    return (
      <>
        <StatusBar style="dark" />
        <NativeSignInScreen
          isLoading={shouldShowNativeSignInLoading}
          isSubmitting={isNativeSignInSubmitting}
          errorMessage={nativeSignInError}
          onGoogleSignIn={handleNativeGoogleSignIn}
        />
      </>
    );
  }

  if (shouldShowBridgeSyncLoading || shouldShowBridgeSyncFailed) {
    return (
      <>
        <StatusBar style="dark" />
        <BridgeSyncScreen
          isLoading={shouldShowBridgeSyncLoading}
          canReauthenticate={canReauthenticate}
          message={bridgeFailureMessage}
          onRetry={handleRetryBridgeSync}
          onReauthenticate={handleReauthenticate}
        />
      </>
    );
  }

  const resolvedWebAppUrl = nativeAuth.supportsNativeSignIn
    ? webAppUrl
    : webAppUrl || runtimeConfig.webAppUrl;

  return (
    <>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.fullscreen}>
        <WebAppContainer
          ref={webAppRef}
          webAppUrl={resolvedWebAppUrl}
          onWebEvent={handleWebEvent}
          onUnrecoverableError={error => {
            captureWrapperError(error, {
              stage: "webview",
              reason: "unrecoverable_error_state",
              profile: runtimeConfig.profile,
              host: runtimeConfig.sanitizedHost,
            });
          }}
        />
      </SafeAreaView>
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
  retryButtonText: {
    color: colors.onPrimary,
    ...typography.button,
  },
  signInErrorText: {
    color: colors.danger,
    ...typography.body,
    textAlign: "center",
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
});
