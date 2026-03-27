import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  type AppStateStatus,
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
import { MOBILE_COPY } from "./src/ui/copy";
import {
  WebAppContainer,
  type WebAppContainerHandle,
} from "./src/webview/web-app-container";
import { captureWrapperError } from "./src/observability/sentry";
import { logInternal } from "./src/observability/internal-logger";
import { colors, spacing, typography } from "./src/theme";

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

export default function App() {
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const runtimeConfig = useMemo(
    () => createRuntimeConfig(),
    [bootstrapAttempt]
  );
  const webAppRef = useRef<WebAppContainerHandle | null>(null);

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
    (event: BridgeEventFromWeb) => {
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
              hasNativeSession: false,
            },
          });
          break;
        case "web.logout_intent":
          logInternal("bridge.web_logout_intent", {
            reason: event.payload.reason ?? "unspecified",
          });
          break;
        case "web.auth_state":
          logInternal("bridge.web_auth_state", {
            authenticated: event.payload.isAuthenticated,
          });
          break;
      }
    },
    [sendNativeEvent]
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

  return (
    <>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.fullscreen}>
        <WebAppContainer
          ref={webAppRef}
          webAppUrl={runtimeConfig.webAppUrl}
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
