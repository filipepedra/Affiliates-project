import AsyncStorage from "@react-native-async-storage/async-storage";
import { normalizeConsentOutcome } from "@teller/open-finance-shared";
import {
  checkAndMarkProcessedCallbackKey,
  parseConsentCallbackDeepLink,
} from "../consent-callback";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

const mockedAsyncStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

describe("mobile consent callback normalization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("maps denied outcome to cancelled", () => {
    expect(normalizeConsentOutcome("denied")).toBe("cancelled");
  });

  it("maps access_denied to cancelled (bug fix: was missing in mobile)", () => {
    expect(normalizeConsentOutcome("access_denied")).toBe("cancelled");
  });

  it("parses denied outcome callback deep-link as cancelled", () => {
    const parsed = parseConsentCallbackDeepLink(
      "teller://open-finance-callback?consentId=consent-1&state=state-1&outcome=denied",
      "https://app.example.com"
    );

    expect(parsed.isConsentCallback).toBe(true);
    expect(parsed.outcome).toBe("cancelled");
  });

  it("accepts only same-origin https resumeUrl", () => {
    const parsed = parseConsentCallbackDeepLink(
      "teller://open-finance-callback?consentId=consent-1&state=state-1&resumeUrl=https%3A%2F%2Fapp.example.com%2Fnova-conexao%2Fcallback%3Ffoo%3D1",
      "https://app.example.com"
    );

    expect(parsed.resumeUrl).toBe(
      "https://app.example.com/nova-conexao/callback?foo=1"
    );
  });

  it("rejects resumeUrl with non-https or foreign origin", () => {
    const httpParsed = parseConsentCallbackDeepLink(
      "teller://open-finance-callback?resumeUrl=http%3A%2F%2Fapp.example.com%2Fnova-conexao%2Fcallback",
      "https://app.example.com"
    );
    const foreignParsed = parseConsentCallbackDeepLink(
      "teller://open-finance-callback?resumeUrl=https%3A%2F%2Fevil.example.com%2Fnova-conexao%2Fcallback",
      "https://app.example.com"
    );

    expect(httpParsed.resumeUrl).toBeUndefined();
    expect(foreignParsed.resumeUrl).toBeUndefined();
  });

  it("infers success outcome when provider code is present", () => {
    const parsed = parseConsentCallbackDeepLink(
      "teller://open-finance-callback?consentId=consent-1&state=state-1&code=provider-code",
      "https://app.example.com"
    );

    expect(parsed.outcome).toBe("success");
  });

  it("builds state-only callback key when consentId is absent (Itaú/BTG FAPI fragment)", () => {
    // Standard OIDC FAPI responses include state but not consentId.
    // The deep-link built by the web callback page carries state= without consentId=.
    const parsed = parseConsentCallbackDeepLink(
      "teller://open-finance-callback?state=fapi-state-xyz&outcome=success&resumeUrl=https%3A%2F%2Fapp.example.com%2Fnova-conexao%2Fcallback%3Ffoo%3D1",
      "https://app.example.com"
    );

    expect(parsed.isConsentCallback).toBe(true);
    expect(parsed.consentId).toBeUndefined();
    expect(parsed.state).toBe("fapi-state-xyz");
    // callbackKey and callbackKeyHash must NOT be undefined — state alone is enough
    expect(parsed.callbackKey).toBe("state:fapi-state-xyz");
    expect(parsed.callbackKeyHash).toMatch(/^cf_[0-9a-f]+$/);
    expect(parsed.outcome).toBe("success");
  });

  it("returns invalid-url route for malformed deep-link", () => {
    const parsed = parseConsentCallbackDeepLink(
      "not a valid url",
      "https://app.example.com"
    );

    expect(parsed.isConsentCallback).toBe(false);
    expect(parsed.route).toBe("invalid-url");
    expect(parsed.outcome).toBe("provider_error");
  });
});

describe("mobile consent callback dedupe", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("prunes expired entries and marks fresh callback as processed", async () => {
    mockedAsyncStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        expired_hash: 899,
        kept_hash: 900,
      })
    );

    const result = await checkAndMarkProcessedCallbackKey({
      callbackKeyHash: "new_hash",
      nowMs: 1000,
      ttlMs: 100,
    });

    expect(result).toEqual({
      isDuplicate: false,
      entryCount: 2,
    });
    expect(mockedAsyncStorage.setItem).toHaveBeenCalledWith(
      "open_finance_consent_resume_keys_v1",
      JSON.stringify({
        kept_hash: 900,
        new_hash: 1000,
      })
    );
  });

  it("returns duplicate when callback key is still inside ttl boundary", async () => {
    mockedAsyncStorage.getItem.mockResolvedValueOnce(
      JSON.stringify({
        duplicate_hash: 900,
      })
    );

    const result = await checkAndMarkProcessedCallbackKey({
      callbackKeyHash: "duplicate_hash",
      nowMs: 1000,
      ttlMs: 100,
    });

    expect(result).toEqual({
      isDuplicate: true,
      entryCount: 1,
    });
    expect(mockedAsyncStorage.setItem).toHaveBeenCalledWith(
      "open_finance_consent_resume_keys_v1",
      JSON.stringify({
        duplicate_hash: 900,
      })
    );
  });
});
