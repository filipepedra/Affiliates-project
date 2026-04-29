import {
  buildCallbackKey,
  hashCallbackKey,
  normalizeConsentOutcome,
  type OpenFinanceConsentOutcome,
} from "../index";

describe("buildCallbackKey", () => {
  it("returns composite key when both consentId and state are present", () => {
    expect(buildCallbackKey("consent-123", "state-xyz")).toBe(
      "consent-123:state-xyz"
    );
  });

  it("returns state-prefixed key when only state is present (FAPI fallback)", () => {
    expect(buildCallbackKey(undefined, "fapi-state-xyz")).toBe(
      "state:fapi-state-xyz"
    );
  });

  it("trims whitespace from consentId and state", () => {
    expect(buildCallbackKey("  consent-123  ", "  state-xyz  ")).toBe(
      "consent-123:state-xyz"
    );
  });

  it("returns undefined when both consentId and state are absent", () => {
    expect(buildCallbackKey()).toBeUndefined();
    expect(buildCallbackKey(undefined, undefined)).toBeUndefined();
  });

  it("returns undefined when both consentId and state are whitespace-only", () => {
    expect(buildCallbackKey("  ", "  ")).toBeUndefined();
  });

  it("returns state-prefixed key when consentId is whitespace-only but state is present", () => {
    expect(buildCallbackKey("  ", "valid-state")).toBe("state:valid-state");
  });
});

describe("hashCallbackKey", () => {
  it("returns a cf_<hex> prefixed string", () => {
    expect(hashCallbackKey("state:abc")).toMatch(/^cf_[0-9a-f]+$/);
  });

  it("is deterministic — same input always produces same output", () => {
    const key = "consent-abc:state-xyz";
    expect(hashCallbackKey(key)).toBe(hashCallbackKey(key));
  });

  it("produces different hashes for different inputs", () => {
    expect(hashCallbackKey("state:abc")).not.toBe(
      hashCallbackKey("consent-123:state-abc")
    );
  });

  it("matches pinned FNV-1a 32-bit hash values (Math.imul implementation)", () => {
    expect(hashCallbackKey("state:abc")).toBe("cf_7f7a6bac");
    expect(hashCallbackKey("consent-123:state-xyz")).toBe("cf_cc6a0875");
    expect(hashCallbackKey("state:fapi-state-xyz")).toBe("cf_7b73472c");
  });
});

describe("normalizeConsentOutcome", () => {
  const successAliases = ["success", "authorized", "authorised", "ok"];
  const cancelledAliases = [
    "cancelled",
    "canceled",
    "cancel",
    "user_cancelled",
    "denied",
    "access_denied",
  ];
  const invalidStateAliases = [
    "invalid_state",
    "state_invalid",
    "invalidstate",
  ];
  const expiredStateAliases = [
    "expired_state",
    "state_expired",
    "expiredstate",
  ];
  const timeoutAliases = ["timeout", "timed_out", "request_timeout"];

  it.each(successAliases)('maps "%s" to success', alias => {
    expect(normalizeConsentOutcome(alias)).toBe<OpenFinanceConsentOutcome>(
      "success"
    );
  });

  it.each(cancelledAliases)('maps "%s" to cancelled', alias => {
    expect(normalizeConsentOutcome(alias)).toBe<OpenFinanceConsentOutcome>(
      "cancelled"
    );
  });

  it.each(invalidStateAliases)('maps "%s" to invalid_state', alias => {
    expect(normalizeConsentOutcome(alias)).toBe<OpenFinanceConsentOutcome>(
      "invalid_state"
    );
  });

  it.each(expiredStateAliases)('maps "%s" to expired_state', alias => {
    expect(normalizeConsentOutcome(alias)).toBe<OpenFinanceConsentOutcome>(
      "expired_state"
    );
  });

  it.each(timeoutAliases)('maps "%s" to timeout', alias => {
    expect(normalizeConsentOutcome(alias)).toBe<OpenFinanceConsentOutcome>(
      "timeout"
    );
  });

  it("is case-insensitive", () => {
    expect(normalizeConsentOutcome("SUCCESS")).toBe("success");
    expect(normalizeConsentOutcome("Cancelled")).toBe("cancelled");
    expect(normalizeConsentOutcome("ACCESS_DENIED")).toBe("cancelled");
  });

  it("trims whitespace before normalizing", () => {
    expect(normalizeConsentOutcome("  success  ")).toBe("success");
  });

  it("returns provider_error for unrecognized values", () => {
    expect(normalizeConsentOutcome("unknown_error")).toBe("provider_error");
    expect(normalizeConsentOutcome("")).toBe("provider_error");
    expect(normalizeConsentOutcome(undefined)).toBe("provider_error");
  });
});
