import * as Sentry from "@sentry/react-native";
import type { AppProfile } from "../config/runtime-policy";
import { logInternalError } from "./internal-logger";

type SentryContext = {
  stage: "bootstrap" | "webview";
  reason: string;
  profile?: AppProfile;
  host?: string;
  attempt?: number;
};

export function captureWrapperError(error: unknown, context: SentryContext): void {
  Sentry.withScope((scope) => {
    scope.setTag("mobile.wrapper.stage", context.stage);
    scope.setTag("mobile.wrapper.reason", context.reason);
    if (context.profile) {
      scope.setTag("mobile.wrapper.profile", context.profile);
    }
    if (context.host) {
      scope.setExtra("mobile.wrapper.host", context.host);
    }
    if (typeof context.attempt === "number") {
      scope.setExtra("mobile.wrapper.attempt", context.attempt);
    }
  });

  Sentry.captureException(error);

  const details = {
    stage: context.stage,
    reason: context.reason,
    profile: context.profile ?? "unknown",
    host: context.host ?? "unknown",
    attempt: context.attempt ?? 0,
  };

  logInternalError("sentry.capture_wrapper_error", details);
}
