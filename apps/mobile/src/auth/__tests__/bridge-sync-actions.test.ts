import {
  isWebStuckFailure,
  shouldShowReauthenticateAction,
} from "../bridge-sync-actions";

describe("isWebStuckFailure", () => {
  it("returns true only for web_stuck", () => {
    expect(isWebStuckFailure("web_stuck")).toBe(true);
    expect(isWebStuckFailure("network_error")).toBe(false);
    expect(isWebStuckFailure(null)).toBe(false);
  });
});

describe("shouldShowReauthenticateAction", () => {
  it("returns false for web_stuck failures", () => {
    expect(shouldShowReauthenticateAction("failed", "web_stuck")).toBe(false);
  });

  it("returns true for failed non-web_stuck failures", () => {
    expect(shouldShowReauthenticateAction("failed", "network_error")).toBe(
      true
    );
  });

  it("returns false when stage is not failed", () => {
    expect(shouldShowReauthenticateAction("bridging", "network_error")).toBe(
      false
    );
  });
});
