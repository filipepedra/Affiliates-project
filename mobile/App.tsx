import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFonts } from "expo-font";
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from "@expo-google-fonts/poppins";
import type { RuntimePolicy } from "./src/config/runtime-policy";
import { resolveRuntimePolicy } from "./src/config/runtime-policy";
import {
  captureMobileException,
  initMobileObservability,
} from "./src/lib/observability";
import { logRuntimeEvent } from "./src/lib/runtime-logger";
import { WebAppContainer } from "./src/screens/WebAppContainer";
import { colors, spacing, typography } from "./src/theme";

type BootstrapState = {
  runtimePolicy: RuntimePolicy | null;
  error: string | null;
};

function resolveBootstrapState(): BootstrapState {
  try {
    const runtimePolicy = resolveRuntimePolicy({
      env: process.env,
      isDev: __DEV__,
    });

    logRuntimeEvent("startup.profile_url_selected", {
      profile: runtimePolicy.profile,
      selectedUrl: runtimePolicy.webAppUrl,
      isReleaseBuild: runtimePolicy.isReleaseBuild,
      localhostAllowed: runtimePolicy.isLocalhostAllowed,
    });

    return { runtimePolicy, error: null };
  } catch (error) {
    captureMobileException(error, {
      scope: "bootstrap",
      reason: "Failed to resolve runtime policy",
      extra: {
        buildProfile: process.env.EXPO_PUBLIC_EAS_BUILD_PROFILE,
      },
    });

    return {
      runtimePolicy: null,
      error:
        "Nao foi possivel iniciar o app. Verifique a configuracao e tente novamente.",
    };
  }
}

export default function App() {
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [isObservabilityReady, setIsObservabilityReady] = useState(false);

  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  useEffect(() => {
    initMobileObservability();
    setIsObservabilityReady(true);
    StatusBar.setBarStyle("dark-content");
    logRuntimeEvent("startup.phase", { phase: "app_boot" });
  }, []);

  const bootstrapState = useMemo(() => {
    if (!isObservabilityReady) {
      return { runtimePolicy: null, error: null };
    }
    return resolveBootstrapState();
  }, [bootstrapAttempt, isObservabilityReady]);

  if (!fontsLoaded || !isObservabilityReady) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.background,
        }}
      >
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!bootstrapState.runtimePolicy) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>
          {bootstrapState.error ??
            "Nao foi possivel iniciar o app. Verifique a configuracao e tente novamente."}
        </Text>
        <Pressable
          style={styles.retryButton}
          onPress={() => {
            logRuntimeEvent("startup.retry_requested", {
              attempt: bootstrapAttempt + 1,
            });
            setBootstrapAttempt(currentAttempt => currentAttempt + 1);
          }}
        >
          <Text style={styles.retryText}>Tentar novamente</Text>
        </Pressable>
      </View>
    );
  }

  return <WebAppContainer runtimePolicy={bootstrapState.runtimePolicy} />;
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  errorText: {
    color: colors.danger,
    fontFamily: typography.medium,
    textAlign: "center",
  },
  retryButton: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  retryText: {
    color: colors.background,
    fontFamily: typography.semibold,
  },
});
