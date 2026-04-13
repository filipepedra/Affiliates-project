import {
  attemptMobileDeepLink,
  buildMobileConsentDeepLink,
  buildMobileResumeUrl,
  checkAndMarkWebCallbackProcessed,
  normalizeConsentCallback,
  normalizeConsentOutcome,
  shouldAttemptMobileDeepLink,
} from "./mobile-consent-callback";

const CALLBACK_DEDUPE_STORAGE_KEY = "open_finance_callback_processed_keys_v1";

describe("mobile consent callback web helpers", () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
  });

  it("maps denied outcome to cancelled", () => {
    expect(normalizeConsentOutcome("denied")).toBe("cancelled");
  });

  it("normalizes callback payload with stable callback key metadata", () => {
    const parsed = normalizeConsentCallback(
      new URLSearchParams("consent_id= consent-1 &state= state-1 &outcome=ok")
    );

    expect(parsed.outcome).toBe("success");
    expect(parsed.consentId).toBe("consent-1");
    expect(parsed.state).toBe("state-1");
    expect(parsed.callbackKey).toBe("consent-1:state-1");
    expect(parsed.callbackKeyHash).toMatch(/^cf_[0-9a-f]+$/);
  });

  it("builds resume url without provider-sensitive oauth parameters", () => {
    const resumeUrl = buildMobileResumeUrl({
      currentCallbackUrl:
        "https://app.example.com/nova-conexao/callback?consentId=1&state=s1&code=abc&error=oops&error_description=desc&errorDescription=desc2",
      outcome: "success",
    });
    const parsed = new URL(resumeUrl);

    expect(parsed.searchParams.get("mobile_callback_resume")).toBe("1");
    expect(parsed.searchParams.get("outcome")).toBe("success");
    expect(parsed.searchParams.has("code")).toBe(false);
    expect(parsed.searchParams.has("error")).toBe(false);
    expect(parsed.searchParams.has("error_description")).toBe(false);
    expect(parsed.searchParams.has("errorDescription")).toBe(false);
  });

  it("builds teller deep-link from normalized callback + resume url", () => {
    const deepLink = buildMobileConsentDeepLink({
      callback: {
        outcome: "cancelled",
        consentId: "consent-1",
        state: "state-1",
      },
      resumeUrl: "https://app.example.com/nova-conexao/callback?foo=1",
    });
    const parsed = new URL(deepLink);

    expect(parsed.protocol).toBe("teller:");
    expect(parsed.host).toBe("open-finance-callback");
    expect(parsed.searchParams.get("outcome")).toBe("cancelled");
    expect(parsed.searchParams.get("consentId")).toBe("consent-1");
    expect(parsed.searchParams.get("state")).toBe("state-1");
    expect(parsed.searchParams.get("resumeUrl")).toBe(
      "https://app.example.com/nova-conexao/callback?foo=1"
    );
  });

  it("dedupes callback keys and prunes entries outside ttl", () => {
    window.localStorage.setItem(
      CALLBACK_DEDUPE_STORAGE_KEY,
      JSON.stringify({
        expired_hash: 899,
        boundary_hash: 900,
      })
    );

    const firstResult = checkAndMarkWebCallbackProcessed({
      callbackKeyHash: "new_hash",
      nowMs: 1000,
      ttlMs: 100,
    });
    const secondResult = checkAndMarkWebCallbackProcessed({
      callbackKeyHash: "boundary_hash",
      nowMs: 1000,
      ttlMs: 100,
    });
    const stored = JSON.parse(
      window.localStorage.getItem(CALLBACK_DEDUPE_STORAGE_KEY) ?? "{}"
    ) as Record<string, number>;

    expect(firstResult).toEqual({
      isDuplicate: false,
      size: 2,
    });
    expect(secondResult).toEqual({
      isDuplicate: true,
      size: 2,
    });
    expect(stored).toEqual({
      boundary_hash: 900,
      new_hash: 1000,
    });
  });

  it("attempts deep-link only for teller scheme", async () => {
    await expect(
      attemptMobileDeepLink({
        deepLinkUrl: "https://app.example.com",
      })
    ).resolves.toBe(false);
  });

  it("attempts deep-link only for mobile user-agent and non-resume flow", () => {
    expect(
      shouldAttemptMobileDeepLink({
        isResumeFlow: false,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit",
      })
    ).toBe(true);
    expect(
      shouldAttemptMobileDeepLink({
        isResumeFlow: false,
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
      })
    ).toBe(false);
    expect(
      shouldAttemptMobileDeepLink({
        isResumeFlow: true,
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
      })
    ).toBe(false);
  });
});
