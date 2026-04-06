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

type WebViewErrorMetadata = {
  errorCode?: number;
  statusCode?: number;
  description?: string;
  url?: string;
};

function summarizeRawMessage(raw: unknown): string {
  if (typeof raw !== "string") {
    return "non_string_payload";
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return "empty_payload";
  }

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const type = typeof parsed.type === "string" ? parsed.type : "unknown_type";
    const version =
      typeof parsed.version === "string" ? parsed.version : "unknown_version";
    return `json:type=${type}:version=${version}`;
  } catch {
    const compact = trimmed.replace(/\s+/g, " ");
    return `text:${compact.slice(0, 120)}`;
  }
}

function sanitizeUrlForLog(rawUrl: string | undefined): string {
  if (!rawUrl) {
    return "unknown";
  }

  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "invalid_url";
  }
}

function isCancelledNavigationError(
  errorCode: number | undefined,
  description: string
): boolean {
  if (errorCode === -999) {
    return true;
  }

  const normalized = description.toLowerCase();
  return (
    normalized.includes("cancelled") ||
    normalized.includes("canceled") ||
    normalized.includes("frame load interrupted")
  );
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
    const raw = nativeEvent.nativeEvent.data;
    const message = parseBridgeEventFromWeb(raw);
    if (!message) {
      logInternal("bridge.web_event_ignored_invalid_payload", {
        summary: summarizeRawMessage(raw),
      });
      return;
    }

    onWebEvent?.(message);
  };

  const setErrorState = (error: Error, metadata?: WebViewErrorMetadata) => {
    setIsLoading(false);
    setErrorMessage(MOBILE_COPY.errors.webviewLoadFailure);
    logInternalError("webview.unrecoverable_error_state", {
      reloadCount,
      errorMessage: error.message,
      errorCode: metadata?.errorCode ?? "none",
      statusCode: metadata?.statusCode ?? "none",
      description: metadata?.description ?? "none",
      url: metadata?.url ?? "unknown",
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
        onLoadStart={() => {
          logInternal("webview.load_start", { reloadCount });
        }}
        onLoadEnd={() => {
          setIsLoading(false);
          logInternal("webview.load_end", { reloadCount });
        }}
        onLoadProgress={event => {
          const progress = Math.round(event.nativeEvent.progress * 100) / 100;
          logInternal("webview.load_progress", {
            progress,
            url: sanitizeUrlForLog(event.nativeEvent.url),
          });
        }}
        onNavigationStateChange={state => {
          logInternal("webview.navigation_state", {
            loading: state.loading,
            canGoBack: state.canGoBack,
            canGoForward: state.canGoForward,
            title: state.title || "none",
            url: sanitizeUrlForLog(state.url),
          });
        }}
        onError={event => {
          const errorCode =
            typeof event.nativeEvent.code === "number"
              ? event.nativeEvent.code
              : undefined;
          const description =
            event.nativeEvent.description || "Unknown WebView load error";
          const sanitizedUrl = sanitizeUrlForLog(event.nativeEvent.url);

          if (isCancelledNavigationError(errorCode, description)) {
            logInternal("webview.error_ignored_cancelled_navigation", {
              reloadCount,
              errorCode: errorCode ?? "none",
              description,
              url: sanitizedUrl,
            });
            return;
          }

          setErrorState(
            new Error(
              `WebView load error (${errorCode ?? "unknown"}): ${description}`
            ),
            {
              errorCode,
              description,
              url: sanitizedUrl,
            }
          );
        }}
        onHttpError={(event: WebViewHttpErrorEvent) => {
          const statusCode = event.nativeEvent.statusCode;
          const sanitizedUrl = sanitizeUrlForLog(event.nativeEvent.url);
          setErrorState(
            new Error(
              `HTTP error while loading WebView: ${statusCode}`
            ),
            {
              statusCode,
              url: sanitizedUrl,
            }
          );
        }}
        onMessage={handleBridgeMessage}
        onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => {
          logInternal("webview.should_start_load", {
            navigationType: request.navigationType ?? "unknown",
            isTopFrame: request.isTopFrame ?? true,
            url: sanitizeUrlForLog(request.url),
            mainDocumentUrl: sanitizeUrlForLog(request.mainDocumentURL),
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
