import {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import type {
  ShouldStartLoadRequest,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
} from "react-native-webview/lib/WebViewTypes";

import type {
  BridgeEventFromNative,
  BridgeEventFromWeb,
} from "../bridge/contracts";
import { parseBridgeEventFromWeb } from "../bridge/parser";
import {
  logInternal,
  logInternalError,
} from "../observability/internal-logger";
import { MOBILE_COPY } from "../ui/copy";
import { colors, spacing, typography } from "../theme";

export type WebAppContainerHandle = {
  postNativeEvent: (event: BridgeEventFromNative) => void;
};

type WebAppContainerProps = {
  webAppUrl: string;
  onWebEvent?: (event: BridgeEventFromWeb) => void;
  onUnrecoverableError?: (error: Error) => void;
};

function sanitizeWebViewUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const searchKeys = Array.from(new Set(parsed.searchParams.keys()))
      .filter(Boolean)
      .sort();
    const serializedKeys =
      searchKeys.length > 0 ? `?keys=${searchKeys.join(",")}` : "";
    return `${parsed.origin}${parsed.pathname}${serializedKeys}`;
  } catch {
    return "invalid-url";
  }
}

export const WebAppContainer = forwardRef<
  WebAppContainerHandle,
  WebAppContainerProps
>(function WebAppContainer(
  { webAppUrl, onWebEvent, onUnrecoverableError }: WebAppContainerProps,
  ref
) {
  const webViewRef = useRef<WebView>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  const source = useMemo(
    () => ({
      uri: webAppUrl,
    }),
    [webAppUrl]
  );

  useImperativeHandle(
    ref,
    () => ({
      postNativeEvent: event => {
        const raw = JSON.stringify(event);
        webViewRef.current?.postMessage(raw);
      },
    }),
    []
  );

  const handleBridgeMessage = (nativeEvent: WebViewMessageEvent) => {
    const message = parseBridgeEventFromWeb(nativeEvent.nativeEvent.data);
    if (!message) {
      logInternal("bridge.web_event_ignored_invalid_payload");
      return;
    }

    onWebEvent?.(message);
  };

  const setErrorState = (error: Error) => {
    setIsLoading(false);
    setErrorMessage(MOBILE_COPY.errors.webviewLoadFailure);
    logInternalError("webview.unrecoverable_error_state", {
      reloadCount,
    });
    onUnrecoverableError?.(error);
  };

  const handleRetry = () => {
    logInternal("webview.retry_requested", {
      nextAttempt: reloadCount + 1,
    });
    setReloadCount(value => value + 1);
    setErrorMessage(null);
    setIsLoading(true);
  };

  if (errorMessage) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{errorMessage}</Text>
        <Pressable onPress={handleRetry} style={styles.retryButton}>
          <Text style={styles.retryText}>{MOBILE_COPY.actions.retry}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isLoading ? (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>{MOBILE_COPY.states.loading}</Text>
        </View>
      ) : null}

      <WebView
        key={reloadCount}
        ref={webViewRef}
        source={source}
        onLoadStart={event => {
          logInternal("webview.load_start", {
            reloadCount,
            url: sanitizeWebViewUrl(event.nativeEvent.url),
          });
        }}
        onLoadEnd={event => {
          setIsLoading(false);
          logInternal("webview.load_end", {
            reloadCount,
            url: sanitizeWebViewUrl(event.nativeEvent.url),
          });
        }}
        onError={event => {
          const description =
            event.nativeEvent.description || "Unknown WebView load error";
          logInternalError("webview.load_error", {
            url: sanitizeWebViewUrl(event.nativeEvent.url),
            reloadCount,
          });
          setErrorState(new Error(description));
        }}
        onHttpError={(event: WebViewHttpErrorEvent) => {
          logInternalError("webview.http_error", {
            url: sanitizeWebViewUrl(event.nativeEvent.url),
            statusCode: event.nativeEvent.statusCode,
            reloadCount,
          });
          setErrorState(
            new Error(
              `HTTP error while loading WebView: ${event.nativeEvent.statusCode}`
            )
          );
        }}
        onMessage={handleBridgeMessage}
        onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => {
          logInternal("webview.navigation_request", {
            url: sanitizeWebViewUrl(request.url),
            navigationType: request.navigationType ?? "unknown",
            isTopFrame: request.isTopFrame,
          });
          return true;
        }}
        startInLoadingState
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.background,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    backgroundColor: colors.background,
    zIndex: 10,
  },
  loadingText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  errorText: {
    textAlign: "center",
    color: colors.danger,
    ...typography.body,
  },
  retryButton: {
    borderRadius: 10,
    backgroundColor: colors.primary,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  retryText: {
    color: colors.onPrimary,
    ...typography.button,
  },
});
