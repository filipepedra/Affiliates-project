import { useCallback } from "react";
import { useAuth, useClerk, useSSO } from "@clerk/clerk-expo";
import {
  resolveNativeSignInResult,
  type NativeSignInResult,
} from "./native-sign-in";

export type NativeSignInProvider = "google" | "apple";

const NATIVE_SIGN_IN_STRATEGY: Record<
  NativeSignInProvider,
  "oauth_google" | "oauth_apple"
> = {
  google: "oauth_google",
  apple: "oauth_apple",
};

export type NativeAuthBridgeClient = {
  isLoaded: boolean;
  hasNativeSession: boolean;
  requestBridgeToken: () => Promise<string | null>;
  signOutNative: () => Promise<void>;
  signInWithProvider: (
    provider: NativeSignInProvider
  ) => Promise<NativeSignInResult>;
};

export function useNativeAuthBridgeClient(): NativeAuthBridgeClient {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { signOut } = useClerk();
  const { startSSOFlow } = useSSO();

  const requestBridgeToken = useCallback(async () => {
    if (!isLoaded || !isSignedIn) {
      return null;
    }

    try {
      const tokenWithBridgeClaim = await getToken({
        template: "teller_bridge",
      });
      if (tokenWithBridgeClaim) {
        return tokenWithBridgeClaim;
      }
    } catch {
      // Fallback to the default session token when template lookup fails.
    }

    try {
      const sessionToken = await getToken();
      if (sessionToken) {
        return sessionToken;
      }
    } catch {
      // Fall through and return null when token retrieval fails.
    }

    return null;
  }, [getToken, isLoaded, isSignedIn]);

  const signOutNative = useCallback(async () => {
    await signOut();
  }, [signOut]);

  const signInWithProvider = useCallback(
    async (provider: NativeSignInProvider): Promise<NativeSignInResult> => {
      if (!isLoaded) {
        return "failed";
      }

      const auth = await startSSOFlow({
        strategy: NATIVE_SIGN_IN_STRATEGY[provider],
      });

      const outcome = resolveNativeSignInResult({
        createdSessionId: auth.createdSessionId,
        hasSetActive: typeof auth.setActive === "function",
        authSessionType: auth.authSessionResult?.type,
      });

      if (outcome === "success" && auth.createdSessionId && auth.setActive) {
        await auth.setActive({
          session: auth.createdSessionId,
        });
      }

      return outcome;
    },
    [isLoaded, startSSOFlow]
  );

  return {
    isLoaded,
    hasNativeSession: Boolean(isLoaded && isSignedIn),
    requestBridgeToken,
    signOutNative,
    signInWithProvider,
  };
}
