import { isWebStuckFailure } from "../bridge-sync-actions";

describe("isWebStuckFailure", () => {
  it("returns true only for web_stuck", () => {
    expect(isWebStuckFailure("web_stuck")).toBe(true);
    expect(isWebStuckFailure("network_error")).toBe(false);
    expect(isWebStuckFailure(null)).toBe(false);
  });
});
