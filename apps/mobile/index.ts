import { registerRootComponent } from "expo";
import { ClerkProvider } from "@clerk/clerk-expo";
import { createElement, type ComponentType, type ReactNode } from "react";

import App from "./App";
import { ClerkBoundApp } from "./src/auth/clerk-bound-app";
import { tokenCache } from "./src/auth/token-cache";

function Root() {
  const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

  if (!publishableKey) {
    return createElement(App);
  }

  return createElement(
    ClerkProvider as unknown as ComponentType<{
      publishableKey: string;
      tokenCache: typeof tokenCache;
      children?: ReactNode;
    }>,
    { publishableKey, tokenCache },
    createElement(ClerkBoundApp)
  );
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
