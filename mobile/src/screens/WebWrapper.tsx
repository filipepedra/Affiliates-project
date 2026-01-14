import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewNavigation } from "react-native-webview";
import { useAuth } from "@clerk/clerk-expo";
import { usePostHog } from "posthog-react-native";
import { colors, spacing, typography } from "../theme";
import { fetchBridgeUrl } from "../lib/bridge";
import { MobileAnalyticsEvents } from "../analytics/events";
import { getMobileEnv } from "../analytics/posthog";

const baseUrl =
  process.env.EXPO_PUBLIC_WEB_BASE_URL ?? "https://app.useteller.com.br";
const envName = getMobileEnv(baseUrl);

export function WebWrapper() {
  const { getToken } = useAuth();
  const posthog = usePostHog();
  const [bridgeUrl, setBridgeUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const retryCount = useRef(0);
  const isBridging = useRef(false);

  const track = (
    event: (typeof MobileAnalyticsEvents)[keyof typeof MobileAnalyticsEvents],
    properties?: Record<string, string>
  ) => {
    if (!posthog) return;
    posthog.capture(event, properties);
  };

  const requestBridge = useCallback(async () => {
    if (isBridging.current) return;
    isBridging.current = true;
    setError(null);
    setIsLoading(true);
    track(MobileAnalyticsEvents.bridgeStarted, { env: envName });

    try {
      const token = await getToken({ template: "mobile_bridge" });
      if (!token) {
        throw new Error("Missing bridge token");
      }

      const response = await fetchBridgeUrl({ baseUrl, token });
      setBridgeUrl(response.bridgeUrl);
      track(MobileAnalyticsEvents.bridgeSucceeded, { env: envName });
      retryCount.current = 0;
    } catch (err) {
      console.error("Bridge failed:", err);
      track(MobileAnalyticsEvents.bridgeFailed, {
        env: envName,
        error_code: "bridge_failed",
      });
      setError("Nao foi possivel conectar. Tente novamente.");
      retryCount.current += 1;
    } finally {
      setIsLoading(false);
      isBridging.current = false;
    }
  }, [getToken]);

  useEffect(() => {
    requestBridge();
  }, [requestBridge]);

  const handleNavigation = (navState: WebViewNavigation) => {
    if (!navState.url) return true;

    try {
      const url = new URL(navState.url);
      const path = url.pathname || "";

      if (path.startsWith("/demo-login") || path.startsWith("/sign-in")) {
        track(MobileAnalyticsEvents.webviewRedirectedToLogin, {
          path,
          env: envName,
        });

        if (retryCount.current < 3) {
          requestBridge();
        } else {
          setError("Nao foi possivel autenticar. Tente novamente.");
        }

        return false;
      }
    } catch (err) {
      console.error("Failed to parse WebView URL:", err);
    }

    return true;
  };

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.error}>{error}</Text>
        <Text style={styles.retryHint} onPress={requestBridge}>
          Tentar novamente
        </Text>
      </View>
    );
  }

  if (isLoading || !bridgeUrl) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Carregando...</Text>
      </View>
    );
  }

  return (
    <WebView
      source={{ uri: bridgeUrl }}
      onShouldStartLoadWithRequest={handleNavigation}
      startInLoadingState
      renderLoading={() => (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.background,
    gap: spacing.sm,
  },
  loadingText: {
    fontFamily: typography.medium,
    color: colors.foreground,
  },
  error: {
    fontFamily: typography.medium,
    color: colors.danger,
    marginBottom: spacing.xs,
  },
  retryHint: {
    fontFamily: typography.semibold,
    color: colors.primary,
  },
});
