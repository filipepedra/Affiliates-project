import { useCallback } from "react";
import { useAuth, useClerk, useSSO } from "@clerk/clerk-expo";
import {
  resolveNativeSignInResult,
  type NativeSignInResult,
} from "./native-sign-in";

export type NativeAuthBridgeClient = {
  isLoaded: boolean;
  hasNativeSession: boolean;
  requestBridgeToken: () => Promise<string | null>;
  signOutNative: () => Promise<void>;
  signInWithGoogle: () => Promise<NativeSignInResult>;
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

  const signInWithGoogle =
    useCallback(async (): Promise<NativeSignInResult> => {
      if (!isLoaded) {
        return "failed";
      }

      const auth = await startSSOFlow({
        strategy: "oauth_google",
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
    }, [isLoaded, startSSOFlow]);

  return {
    isLoaded,
    hasNativeSession: Boolean(isLoaded && isSignedIn),
    requestBridgeToken,
    signOutNative,
    signInWithGoogle,
  };
}
