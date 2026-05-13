import {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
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
import { clearWebStorage } from "./clear-web-storage";
import { isAllowedNavigation } from "./is-allowed-navigation";
import { buildReloadViewState } from "./reload-state";

type CookieManagerModule = {
  clearAll: (useWebKit?: boolean) => Promise<boolean>;
};

let cachedCookieManager: CookieManagerModule | null | undefined;

function loadCookieManager(): CookieManagerModule | null {
  if (cachedCookieManager !== undefined) {
    return cachedCookieManager;
  }
  try {
    // The package ships a native module; if it isn't linked in the running
    // iOS/Android build (e.g. legacy dev client), fall back to JS-only clearCache.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@react-native-cookies/cookies");
    cachedCookieManager = (mod?.default ?? mod) as CookieManagerModule | null;
  } catch {
    cachedCookieManager = null;
  }
  return cachedCookieManager;
}

export type WebAppContainerHandle = {
  postNativeEvent: (event: BridgeEventFromNative) => void;
  forceReload: () => void;
  clearWebViewSession: () => Promise<void>;
};

type WebAppContainerProps = {
  webAppUrl: string;
  onWebEvent?: (event: BridgeEventFromWeb) => void;
  onUnrecoverableError?: (error: Error) => void;
  onBridgePageLoaded?: () => void;
  onFirstLoadEnd?: () => void;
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

function sanitizeWebViewUrl(rawUrl: string | undefined): string {
  if (!rawUrl) {
    return "unknown";
  }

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
  {
    webAppUrl,
    onWebEvent,
    onUnrecoverableError,
    onBridgePageLoaded,
    onFirstLoadEnd,
  }: WebAppContainerProps,
  ref
) {
  const webViewRef = useRef<WebView>(null);
  const firstLoadEndFiredRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [isReloading, setIsReloading] = useState(false);
  const retryAttemptsRef = useRef(0);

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
      forceReload: () => {
        setReloadCount(currentReloadCount => {
          const nextState = buildReloadViewState(currentReloadCount);
          setErrorMessage(nextState.nextErrorMessage);
          return nextState.nextReloadCount;
        });
      },
      clearWebViewSession: async () => {
        const cookieManager = loadCookieManager();
        if (cookieManager) {
          try {
            await cookieManager.clearAll(true);
          } catch (error) {
            logInternalError("webview.clear_cookies_failed", {
              errorClass: error instanceof Error ? error.name : "unknown",
            });
          }
        } else {
          logInternal("webview.clear_cookies_skipped_no_native_module");
        }
        try {
          webViewRef.current?.clearCache?.(true);
        } catch (error) {
          logInternalError("webview.clear_cache_failed", {
            errorClass: error instanceof Error ? error.name : "unknown",
          });
        }
        clearWebStorage(
          webViewRef.current?.injectJavaScript?.bind(webViewRef.current),
          logInternalError
        );
        setReloadCount(currentReloadCount => currentReloadCount + 1);
        setErrorMessage(null);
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
    setIsReloading(false);
    setErrorMessage(MOBILE_COPY.errors.webviewLoadFailure);
    logInternalError("webview.unrecoverable_error_state", {
      reloadCount,
      retryAttempts: retryAttemptsRef.current,
      errorMessage: error.message,
      errorCode: metadata?.errorCode ?? "none",
      statusCode: metadata?.statusCode ?? "none",
      description: metadata?.description ?? "none",
      url: metadata?.url ?? "unknown",
    });
    onUnrecoverableError?.(error);
  };

  const handleRetry = () => {
    if (isReloading) {
      return;
    }
    retryAttemptsRef.current += 1;
    logInternal("webview.retry_requested", {
      reloadCount,
      nextAttempt: retryAttemptsRef.current,
    });
    setIsReloading(true);
    setErrorMessage(null);
    webViewRef.current?.reload();
  };

  return (
    <View style={styles.container}>
      <WebView
        key={reloadCount}
        ref={webViewRef}
        source={source}
        onLoadStart={event => {
          logInternal("webview.load_start", {
            reloadCount,
            retryAttempts: retryAttemptsRef.current,
            url: sanitizeWebViewUrl(event.nativeEvent.url),
          });
        }}
        onLoadEnd={event => {
          const url = event.nativeEvent.url;
          logInternal("webview.load_end", {
            reloadCount,
            retryAttempts: retryAttemptsRef.current,
            url: sanitizeWebViewUrl(url),
          });
          setIsReloading(false);
          const isAllowed = isAllowedNavigation(url).allowed;
          if (isAllowed) {
            retryAttemptsRef.current = 0;
          }
          if (onBridgePageLoaded && isAllowed) {
            onBridgePageLoaded();
          }
          if (
            onFirstLoadEnd &&
            isAllowed &&
            !firstLoadEndFiredRef.current
          ) {
            firstLoadEndFiredRef.current = true;
            onFirstLoadEnd();
          }
        }}
        onLoadProgress={event => {
          const progress = Math.round(event.nativeEvent.progress * 100) / 100;
          logInternal("webview.load_progress", {
            progress,
            url: sanitizeWebViewUrl(event.nativeEvent.url),
          });
        }}
        onNavigationStateChange={state => {
          logInternal("webview.navigation_state", {
            loading: state.loading,
            canGoBack: state.canGoBack,
            canGoForward: state.canGoForward,
            title: state.title || "none",
            url: sanitizeWebViewUrl(state.url),
          });
        }}
        onError={event => {
          const errorCode =
            typeof event.nativeEvent.code === "number"
              ? event.nativeEvent.code
              : undefined;
          const description =
            event.nativeEvent.description || "Unknown WebView load error";
          const sanitizedUrl = sanitizeWebViewUrl(event.nativeEvent.url);

          if (isCancelledNavigationError(errorCode, description)) {
            logInternal("webview.error_ignored_cancelled_navigation", {
              reloadCount,
              retryAttempts: retryAttemptsRef.current,
              errorCode: errorCode ?? "none",
              description,
              url: sanitizedUrl,
            });
            return;
          }

          logInternalError("webview.load_error", {
            url: sanitizedUrl,
            errorCode: errorCode ?? "none",
            description,
            reloadCount,
            retryAttempts: retryAttemptsRef.current,
          });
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
          const sanitizedUrl = sanitizeWebViewUrl(event.nativeEvent.url);
          logInternalError("webview.http_error", {
            url: sanitizedUrl,
            statusCode,
            reloadCount,
            retryAttempts: retryAttemptsRef.current,
          });
          setErrorState(
            new Error(`HTTP error while loading WebView: ${statusCode}`),
            {
              statusCode,
              url: sanitizedUrl,
            }
          );
        }}
        onMessage={handleBridgeMessage}
        onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => {
          const { allowed, reason } = isAllowedNavigation(request.url);
          logInternal("webview.navigation_request", {
            url: sanitizeWebViewUrl(request.url),
            navigationType: request.navigationType ?? "unknown",
            isTopFrame: request.isTopFrame,
            mainDocumentUrl: sanitizeWebViewUrl(request.mainDocumentURL),
            allowed,
            reason,
          });
          return allowed;
        }}
        startInLoadingState
      />
      {errorMessage ? (
        <View style={styles.errorOverlay} pointerEvents="auto">
          <Text style={styles.errorText}>{errorMessage}</Text>
          <Pressable
            onPress={handleRetry}
            disabled={isReloading}
            style={[
              styles.retryButton,
              isReloading && styles.retryButtonDisabled,
            ]}
          >
            <Text style={styles.retryText}>{MOBILE_COPY.actions.retry}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.background,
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
  retryButtonDisabled: {
    opacity: 0.5,
  },
  retryText: {
    color: colors.onPrimary,
    ...typography.button,
  },
});
