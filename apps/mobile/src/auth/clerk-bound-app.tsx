import App, { type NativeAuthBridgeAdapter } from "../../App";
import { useNativeAuthBridgeClient } from "./use-native-auth-bridge-client";

export function ClerkBoundApp() {
  const nativeAuthClient = useNativeAuthBridgeClient();

  const adapter: NativeAuthBridgeAdapter = {
    supportsNativeSignIn: true,
    isLoaded: nativeAuthClient.isLoaded,
    hasNativeSession: nativeAuthClient.hasNativeSession,
    requestBridgeToken: nativeAuthClient.requestBridgeToken,
    signOutNative: nativeAuthClient.signOutNative,
    getLastNativeSignInDiagnostic:
      nativeAuthClient.getLastNativeSignInDiagnostic,
    signInWithProvider: nativeAuthClient.signInWithProvider,
  };

  return <App nativeAuth={adapter} />;
}
