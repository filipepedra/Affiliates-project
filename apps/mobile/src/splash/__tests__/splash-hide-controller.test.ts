import {
  SPLASH_WEBVIEW_FALLBACK_MS,
  decideSplashHideStrategy,
  urlOriginMatches,
} from "../splash-hide-controller";

describe("SPLASH_WEBVIEW_FALLBACK_MS", () => {
  it("exports the production fallback timeout used by the splash effect", () => {
    expect(SPLASH_WEBVIEW_FALLBACK_MS).toBe(3000);
  });
});

describe("decideSplashHideStrategy", () => {
  const base = {
    runtimeConfigOk: true,
    nativeAuthEnabled: true,
    shouldShowNativeSignIn: false,
    hasWebAppUrl: false,
  };

  it("hides immediately when runtime config bootstrap failed", () => {
    expect(decideSplashHideStrategy({ ...base, runtimeConfigOk: false })).toBe(
      "hide_now"
    );
  });

  it("hides immediately when native sign-in is being shown", () => {
    expect(
      decideSplashHideStrategy({ ...base, shouldShowNativeSignIn: true })
    ).toBe("hide_now");
  });

  it("hides immediately when native auth is disabled", () => {
    expect(
      decideSplashHideStrategy({ ...base, nativeAuthEnabled: false })
    ).toBe("hide_now");
  });

  it("waits for webview when the authenticated webview path is active", () => {
    expect(decideSplashHideStrategy({ ...base, hasWebAppUrl: true })).toBe(
      "wait_for_webview"
    );
  });

  it("waits when the auth surface is not ready yet (no url, no native sign-in)", () => {
    expect(decideSplashHideStrategy(base)).toBe("wait");
  });
});

describe("urlOriginMatches", () => {
  it("matches when origins are equal regardless of path", () => {
    expect(
      urlOriginMatches(
        "https://app.useteller.com.br/dashboard",
        "https://app.useteller.com.br"
      )
    ).toBe(true);
  });

  it("does not match when origins differ (Clerk frontend API vs web app)", () => {
    expect(
      urlOriginMatches(
        "https://clerk.useteller.com.br/v1/client/sessions",
        "https://app.useteller.com.br"
      )
    ).toBe(false);
  });

  it("does not match across http vs https schemes", () => {
    expect(
      urlOriginMatches(
        "http://app.useteller.com.br/",
        "https://app.useteller.com.br/"
      )
    ).toBe(false);
  });

  it("returns false for empty or invalid URLs", () => {
    expect(urlOriginMatches(undefined, "https://app.useteller.com.br")).toBe(
      false
    );
    expect(urlOriginMatches("https://app.useteller.com.br", undefined)).toBe(
      false
    );
    expect(
      urlOriginMatches("not a url", "https://app.useteller.com.br")
    ).toBe(false);
  });
});
