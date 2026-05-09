import {
  isWebStuckFailure,
  shouldTransitionToLoginRequired,
} from "../bridge-sync-actions";

describe("isWebStuckFailure", () => {
  it("returns true only for web_stuck", () => {
    expect(isWebStuckFailure("web_stuck")).toBe(true);
    expect(isWebStuckFailure("network_error")).toBe(false);
    expect(isWebStuckFailure(null)).toBe(false);
  });
});

describe("shouldTransitionToLoginRequired", () => {
  it("returns true for all failed states with a failure kind", () => {
    expect(shouldTransitionToLoginRequired("failed", "web_stuck")).toBe(true);
    expect(shouldTransitionToLoginRequired("failed", "network_error")).toBe(
      true
    );
  });

  it("returns false when stage is not failed or failure is missing", () => {
    expect(shouldTransitionToLoginRequired("bridging", "network_error")).toBe(
      false
    );
    expect(shouldTransitionToLoginRequired("failed", null)).toBe(false);
  });
});
