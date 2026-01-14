import type { PropsWithChildren } from "react";
import { PostHogProvider } from "posthog-react-native";
import { MobileEnv } from "./events";

const posthogKey = process.env.EXPO_PUBLIC_POSTHOG_KEY ?? "";
const posthogHost = process.env.EXPO_PUBLIC_POSTHOG_HOST ?? "";

export function getMobileEnv(baseUrl?: string): MobileEnv {
  if (!baseUrl) return "dev";
  if (baseUrl.includes("192.168.") || baseUrl.includes("localhost")) {
    return "dev";
  }
  if (baseUrl.includes("staging")) {
    return "staging";
  }
  return "prod";
}

export function MobilePostHogProvider({ children }: PropsWithChildren) {
  const disabled = __DEV__ || !posthogKey || !posthogHost;

  return (
    <PostHogProvider
      apiKey={posthogKey}
      options={{
        host: posthogHost,
        disabled,
      }}
    >
      {children}
    </PostHogProvider>
  );
}
