import { registerRootComponent } from "expo";
import { ClerkProvider } from "@clerk/clerk-expo";
import * as WebBrowser from "expo-web-browser";
import { createElement, type ComponentType, type ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import App from "./App";
import { ClerkBoundApp } from "./src/auth/clerk-bound-app";
import { tokenCache } from "./src/auth/token-cache";

WebBrowser.maybeCompleteAuthSession();

function isReleaseProfile(rawProfile: string | undefined): boolean {
  return rawProfile === "preview" || rawProfile === "production";
}

function Root() {
  const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const appProfile = process.env.EXPO_PUBLIC_APP_PROFILE;
  const releaseProfile = isReleaseProfile(appProfile);

  let inner: ReactNode;
  if (!publishableKey) {
    if (releaseProfile) {
      throw new Error(
        "Missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY for release profile."
      );
    }

    console.info(
      `[mobile] auth.bridge.disabled {"profile":"${appProfile ?? "development"}","reason":"missing_clerk_publishable_key"}`
    );
    inner = createElement(App);
  } else {
    console.info(
      `[mobile] auth.bridge.enabled {"profile":"${appProfile ?? "development"}"}`
    );

    inner = createElement(
      ClerkProvider as unknown as ComponentType<{
        publishableKey: string;
        tokenCache: typeof tokenCache;
        children?: ReactNode;
      }>,
      { publishableKey, tokenCache },
      createElement(ClerkBoundApp)
    );
  }

  return createElement(SafeAreaProvider, null, inner);
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
