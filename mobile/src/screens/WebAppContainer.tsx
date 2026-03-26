import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import type {
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
} from "react-native-webview/lib/WebViewTypes";
import type { RuntimePolicy } from "../config/runtime-policy";
import {
  createNativeLifecycleEvent,
  createNativeSessionHintEvent,
  parseBridgeEventFromWeb,
  serializeBridgeEventFromNative,
} from "../lib/bridge-contract";
import { captureMobileException } from "../lib/observability";
import { logRuntimeEvent } from "../lib/runtime-logger";
import {
  canRetryWebView,
  initialWebViewRuntimeState,
  MAX_WEBVIEW_RETRY_ATTEMPTS,
  webViewRuntimeReducer,
} from "../lib/webview-runtime";
import { colors, spacing, typography } from "../theme";

type WebAppContainerProps = {
  runtimePolicy: RuntimePolicy;
};

export function WebAppContainer({ runtimePolicy }: WebAppContainerProps) {
  const webViewRef = useRef<WebView>(null);
  const didCaptureUnrecoverableError = useRef(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [runtimeState, dispatchRuntime] = useReducer(
    webViewRuntimeReducer,
    initialWebViewRuntimeState
  );

  const sendNativeEventToWeb = useCallback(
    (payload: Parameters<typeof serializeBridgeEventFromNative>[0]) => {
      webViewRef.current?.postMessage(serializeBridgeEventFromNative(payload));
      logRuntimeEvent("bridge.native_event.sent", {
        eventType: payload.type,
        version: payload.version,
      });
    },
    []
  );

  useEffect(() => {
    logRuntimeEvent("startup.phase", {
      phase: "webview_mount",
      profile: runtimePolicy.profile,
      selectedUrl: runtimePolicy.webAppUrl,
    });

    try {
      sendNativeEventToWeb(createNativeSessionHintEvent(false));
    } catch (error) {
      captureMobileException(error, {
        scope: "webview_mount",
        reason: "Failed to send initial native event to WebView",
        extra: {
          profile: runtimePolicy.profile,
        },
      });
    }

    const appStateSubscription = AppState.addEventListener(
      "change",
      nextState => {
        if (
          nextState === "active" ||
          nextState === "background" ||
          nextState === "inactive"
        ) {
          sendNativeEventToWeb(createNativeLifecycleEvent(nextState));
        }
      }
    );

    return () => {
      appStateSubscription.remove();
    };
  }, [runtimePolicy.profile, runtimePolicy.webAppUrl, sendNativeEventToWeb]);

  useEffect(() => {
    if (
      runtimeState.phase === "error" &&
      !canRetryWebView(runtimeState) &&
      !didCaptureUnrecoverableError.current
    ) {
      didCaptureUnrecoverableError.current = true;
      captureMobileException(
        new Error("Retry attempts exhausted for WebView"),
        {
          scope: "webview_unrecoverable",
          reason: "WebView reached unrecoverable error state",
          extra: {
            retryAttempts: runtimeState.retryAttempts,
            fallbackReason: runtimeState.fallbackReason,
            lastErrorCode: runtimeState.lastErrorCode ?? "unknown",
          },
        }
      );
    }
  }, [runtimeState]);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    const parsedEvent = parseBridgeEventFromWeb(event.nativeEvent.data);
    if (!parsedEvent) {
      logRuntimeEvent("bridge.web_event.ignored", {
        reason: "invalid_or_unknown_payload",
      });
      return;
    }

    logRuntimeEvent("bridge.web_event.received", {
      eventType: parsedEvent.type,
    });
  }, []);

  const handleLoadStart = useCallback(() => {
    dispatchRuntime({ type: "WEBVIEW_LOAD_START" });
    logRuntimeEvent("webview.load_start", {
      selectedUrl: runtimePolicy.webAppUrl,
    });
  }, [runtimePolicy.webAppUrl]);

  const handleLoadSuccess = useCallback(() => {
    dispatchRuntime({ type: "WEBVIEW_LOAD_SUCCESS" });
    didCaptureUnrecoverableError.current = false;
    logRuntimeEvent("webview.load_success", {
      selectedUrl: runtimePolicy.webAppUrl,
    });
    sendNativeEventToWeb(createNativeSessionHintEvent(false));
  }, [runtimePolicy.webAppUrl, sendNativeEventToWeb]);

  const handleLoadError = useCallback(
    (event: WebViewErrorEvent) => {
      dispatchRuntime({
        type: "WEBVIEW_LOAD_ERROR",
        reason: "load_error",
        code: event.nativeEvent.code,
      });

      captureMobileException(new Error("WebView load error"), {
        scope: "webview_load",
        reason: "WebView failed to load URL",
        extra: {
          errorCode: event.nativeEvent.code,
          retryAttempts: runtimeState.retryAttempts,
          fallbackReason: "load_error",
        },
      });
    },
    [runtimeState.retryAttempts]
  );

  const handleHttpError = useCallback(
    (event: WebViewHttpErrorEvent) => {
      dispatchRuntime({
        type: "WEBVIEW_LOAD_ERROR",
        reason: "http_error",
        code: event.nativeEvent.statusCode,
      });

      captureMobileException(new Error("WebView HTTP error"), {
        scope: "webview_load",
        reason: "WebView returned HTTP error",
        extra: {
          statusCode: event.nativeEvent.statusCode,
          retryAttempts: runtimeState.retryAttempts,
          fallbackReason: "http_error",
        },
      });
    },
    [runtimeState.retryAttempts]
  );

  const handleRetry = useCallback(() => {
    if (!canRetryWebView(runtimeState)) {
      logRuntimeEvent("webview.retry_blocked", {
        retryAttempts: runtimeState.retryAttempts,
      });
      return;
    }

    dispatchRuntime({ type: "RETRY" });
    setReloadNonce(currentNonce => currentNonce + 1);
    logRuntimeEvent("webview.retry_attempted", {
      attempt: runtimeState.retryAttempts + 1,
      fallbackReason: runtimeState.fallbackReason ?? "unknown",
    });
  }, [runtimeState]);

  if (runtimeState.phase === "error") {
    const allowRetry = canRetryWebView(runtimeState);

    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Falha ao carregar o app</Text>
        <Text style={styles.errorText}>
          Verifique sua conexao e tente novamente.
        </Text>
        <Text style={styles.retryCount}>
          Tentativa {runtimeState.retryAttempts} de {MAX_WEBVIEW_RETRY_ATTEMPTS}
        </Text>
        {allowRetry ? (
          <Pressable style={styles.retryButton} onPress={handleRetry}>
            <Text style={styles.retryButtonText}>Tentar novamente</Text>
          </Pressable>
        ) : (
          <Text style={styles.errorText}>
            Nao foi possivel recuperar automaticamente. Feche e abra o app
            novamente.
          </Text>
        )}
      </View>
    );
  }

  return (
    <WebView
      key={reloadNonce}
      ref={webViewRef}
      source={{ uri: runtimePolicy.webAppUrl }}
      onLoadStart={handleLoadStart}
      onLoadEnd={handleLoadSuccess}
      onError={handleLoadError}
      onHttpError={handleHttpError}
      onMessage={handleMessage}
      onShouldStartLoadWithRequest={() => true}
      startInLoadingState
    />
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  errorTitle: {
    color: colors.foreground,
    fontFamily: typography.bold,
    fontSize: 18,
  },
  errorText: {
    color: colors.foreground,
    fontFamily: typography.medium,
    textAlign: "center",
  },
  retryCount: {
    color: colors.foreground,
    fontFamily: typography.regular,
  },
  retryButton: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  retryButtonText: {
    color: colors.background,
    fontFamily: typography.semibold,
  },
});
