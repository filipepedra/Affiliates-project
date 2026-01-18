import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSignIn, useSSO } from "@clerk/clerk-expo";
import * as AuthSession from "expo-auth-session";
import { usePostHog } from "posthog-react-native";
import { colors, radius, spacing, typography } from "../theme";
import {
  MobileAnalyticsEvents,
  MobileAuthMethod,
} from "../analytics/events";
import { getMobileEnv } from "../analytics/posthog";

const webBaseUrl = process.env.EXPO_PUBLIC_WEB_BASE_URL ?? "";
const envName = getMobileEnv(webBaseUrl);

export function AuthScreen() {
  const { signIn, isLoaded, setActive } = useSignIn();
  const { startSSOFlow } = useSSO();
  const posthog = usePostHog();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const track = (
    event: (typeof MobileAnalyticsEvents)[keyof typeof MobileAnalyticsEvents],
    properties?: Record<string, string>
  ) => {
    if (!posthog) return;
    posthog.capture(event, properties);
  };

  const handleSSO = async (method: MobileAuthMethod) => {
    setError(null);
    setIsLoading(true);
    track(MobileAnalyticsEvents.authSignInStarted, { method, env: envName });

    try {
      const redirectUrl = AuthSession.makeRedirectUri({
        path: "sso-callback",
      });

      const { createdSessionId, setActive } = await startSSOFlow({
        strategy: method === "apple" ? "oauth_apple" : "oauth_google",
        redirectUrl,
      });

      if (createdSessionId) {
        await setActive({ session: createdSessionId });
        track(MobileAnalyticsEvents.authSignInSucceeded, {
          method,
          env: envName,
        });
        return;
      }

      throw new Error("SSO session not created");
    } catch (err) {
      console.error("Native SSO login failed:", err);
      track(MobileAnalyticsEvents.authSignInFailed, {
        method,
        env: envName,
        error_code: "sso_failed",
      });
      setError("Nao foi possivel entrar. Tente novamente.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    if (!signIn || !isLoaded) return;

    setError(null);
    setIsLoading(true);
    track(MobileAnalyticsEvents.authSignInStarted, {
      method: "demo",
      env: envName,
    });

    try {
      const signInAttempt = await signIn.create({
        identifier: email,
      });

      const completeSignIn = await signInAttempt.attemptFirstFactor({
        strategy: "password",
        password,
      });

      if (completeSignIn.status === "complete" && setActive) {
        await setActive({ session: completeSignIn.createdSessionId });
        track(MobileAnalyticsEvents.authSignInSucceeded, {
          method: "demo",
          env: envName,
        });
        return;
      }

      track(MobileAnalyticsEvents.authSignInFailed, {
        method: "demo",
        env: envName,
        error_code: "demo_incomplete",
      });
      setError("Email ou senha invalidos.");
    } catch (err) {
      console.error("Demo login failed:", err);
      track(MobileAnalyticsEvents.authSignInFailed, {
        method: "demo",
        env: envName,
        error_code: "demo_failed",
      });
      setError("Email ou senha invalidos.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.branding}>
          <Image
            source={require("../../assets/icon.png")}
            style={styles.logo}
          />
          <Text style={styles.title}>Teller</Text>
          <Text style={styles.subtitle}>Entre para continuar</Text>
        </View>

        <View style={styles.card}>
          <TouchableOpacity
            style={styles.socialButton}
            onPress={() => handleSSO("apple")}
            disabled={isLoading}
          >
            <Text style={styles.socialButtonText}>Entrar com Apple</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.socialButton}
            onPress={() => handleSSO("google")}
            disabled={isLoading}
          >
            <Text style={styles.socialButtonText}>Entrar com Google</Text>
          </TouchableOpacity>

          <View style={styles.divider} />

          <Text style={styles.sectionTitle}>Acesso demo</Text>
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#6b7280"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
            editable={!isLoading}
          />
          <TextInput
            style={styles.input}
            placeholder="Senha"
            placeholderTextColor="#6b7280"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            editable={!isLoading}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={handleDemoLogin}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.background} />
            ) : (
              <Text style={styles.primaryButtonText}>Entrar</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    justifyContent: "center",
  },
  branding: {
    alignItems: "center",
    marginBottom: spacing.lg,
  },
  logo: {
    width: 72,
    height: 72,
    marginBottom: spacing.sm,
  },
  title: {
    fontSize: 28,
    color: colors.foreground,
    fontFamily: typography.bold,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: 14,
    color: "#475569",
    fontFamily: typography.regular,
  },
  card: {
    backgroundColor: colors.muted,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  socialButton: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: "center",
    backgroundColor: colors.background,
  },
  socialButtonText: {
    fontFamily: typography.medium,
    color: colors.foreground,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.sm,
  },
  sectionTitle: {
    fontFamily: typography.semibold,
    color: colors.foreground,
    marginBottom: spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontFamily: typography.regular,
    color: colors.foreground,
    backgroundColor: colors.background,
  },
  primaryButton: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  primaryButtonText: {
    fontFamily: typography.semibold,
    color: colors.background,
  },
  error: {
    color: colors.danger,
    fontFamily: typography.medium,
  },
});
