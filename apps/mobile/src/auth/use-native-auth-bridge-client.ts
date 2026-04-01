import { useCallback, useEffect, useRef } from "react";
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
  const { isLoaded, isSignedIn, getToken, sessionId } = useAuth();
  const { signOut } = useClerk();
  const { startSSOFlow } = useSSO();
  const sessionIdRef = useRef<string | null>(sessionId ?? null);

  useEffect(() => {
    sessionIdRef.current = sessionId ?? null;
  }, [sessionId]);

  const waitForSessionId = useCallback(async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const currentSessionId = sessionIdRef.current?.trim();
      if (currentSessionId) {
        return currentSessionId;
      }

      if (attempt < 2) {
        await new Promise(resolve => {
          setTimeout(resolve, 150);
        });
      }
    }

    return null;
  }, []);

  const requestBridgeToken = useCallback(async () => {
    if (!isLoaded || !isSignedIn) {
      return null;
    }

    const resolvedSessionId = await waitForSessionId();
    if (resolvedSessionId) {
      return `session:${resolvedSessionId}`;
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
      // Fall through to session-id fallback.
    }

    return null;
  }, [getToken, isLoaded, isSignedIn, waitForSessionId]);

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
