import { recoverFromWebAppStuck } from "../web-stuck-recovery";

jest.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

const captureAuthBridgeError = jest.fn();
const logInternal = jest.fn();

jest.mock("../../observability/sentry", () => ({
  captureAuthBridgeError: (...args: unknown[]) =>
    captureAuthBridgeError(...args),
}));

jest.mock("../../observability/internal-logger", () => ({
  logInternal: (...args: unknown[]) => logInternal(...args),
}));

describe("recoverFromWebAppStuck", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("forces reload, resets bridge state, and captures sentry with web_stuck", () => {
    const forceReload = jest.fn();
    const clearRecoveryRetryTimer = jest.fn();
    const clearBridgeWebEventTimer = jest.fn();
    const dispatchBridge = jest.fn();
    const setWebAppUrl = jest.fn();

    recoverFromWebAppStuck({
      forceReload,
      clearRecoveryRetryTimer,
      clearBridgeWebEventTimer,
      dispatchBridge,
      setWebAppUrl,
      trigger: "foreground_refresh",
      reason: "bridge_frozen",
    });

    expect(clearRecoveryRetryTimer).toHaveBeenCalledTimes(1);
    expect(clearBridgeWebEventTimer).toHaveBeenCalledTimes(1);
    expect(forceReload).toHaveBeenCalledTimes(1);
    expect(setWebAppUrl).toHaveBeenCalledWith("");
    expect(dispatchBridge).toHaveBeenCalledWith({
      type: "SYNC_FAILED",
      trigger: "foreground_refresh",
      failureKind: "web_stuck",
    });
    expect(logInternal).toHaveBeenCalledWith(
      "auth_bridge.web_app_stuck_after_bridge",
      {
        trigger: "foreground_refresh",
        reason: "bridge_frozen",
      }
    );
    expect(captureAuthBridgeError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        authStage: "failed",
        failureKind: "web_stuck",
        platform: "ios",
      })
    );
  });
});
