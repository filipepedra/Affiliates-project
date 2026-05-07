import { Platform } from "react-native";

import type { BridgeAuthSyncAction } from "./bridge-orchestrator";
import { captureAuthBridgeError } from "../observability/sentry";
import { logInternal } from "../observability/internal-logger";

export type WebStuckRecoveryDeps = {
  forceReload: () => void;
  clearRecoveryRetryTimer: () => void;
  clearBridgeWebEventTimer: () => void;
  dispatchBridge: (action: BridgeAuthSyncAction) => void;
  setWebAppUrl: (url: string) => void;
  trigger: "initial" | "web_ready" | "foreground_refresh" | "desync_recovery";
  reason?: string;
};

export function recoverFromWebAppStuck({
  forceReload,
  clearRecoveryRetryTimer,
  clearBridgeWebEventTimer,
  dispatchBridge,
  setWebAppUrl,
  trigger,
  reason,
}: WebStuckRecoveryDeps): void {
  clearRecoveryRetryTimer();
  clearBridgeWebEventTimer();
  forceReload();
  setWebAppUrl("");

  dispatchBridge({
    type: "SYNC_FAILED",
    trigger,
    failureKind: "web_stuck",
  });

  logInternal("auth_bridge.web_app_stuck_after_bridge", {
    trigger,
    reason: reason ?? "none",
  });

  captureAuthBridgeError(new Error("web_app_stuck_after_bridge"), {
    authStage: "failed",
    failureKind: "web_stuck",
    platform: Platform.OS,
  });
}
