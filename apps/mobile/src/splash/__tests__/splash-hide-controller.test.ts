import { decideSplashHideStrategy } from "../splash-hide-controller";

describe("decideSplashHideStrategy", () => {
  const base = {
    runtimeConfigOk: true,
    nativeAuthEnabled: true,
    shouldShowNativeSignIn: false,
    hasWebAppUrl: false,
  };

  it("hides immediately when runtime config bootstrap failed", () => {
    expect(
      decideSplashHideStrategy({ ...base, runtimeConfigOk: false })
    ).toEqual({ kind: "hide_now" });
  });

  it("hides immediately when native sign-in is being shown", () => {
    expect(
      decideSplashHideStrategy({ ...base, shouldShowNativeSignIn: true })
    ).toEqual({ kind: "hide_now" });
  });

  it("hides immediately when native auth is disabled", () => {
    expect(
      decideSplashHideStrategy({ ...base, nativeAuthEnabled: false })
    ).toEqual({ kind: "hide_now" });
  });

  it("waits for webview when the authenticated webview path is active", () => {
    expect(
      decideSplashHideStrategy({ ...base, hasWebAppUrl: true })
    ).toEqual({ kind: "wait_for_webview" });
  });

  it("waits when the auth surface is not ready yet (no url, no native sign-in)", () => {
    expect(decideSplashHideStrategy(base)).toEqual({ kind: "wait" });
  });
});

describe("splash fallback timer behavior", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  type Harness = {
    hideSplash: jest.Mock;
    armFallback: () => () => void;
    signalFirstLoadEnd: () => void;
    isFirstLoadDone: () => boolean;
  };

  // Mirror App.tsx behavior in a tiny harness so we can verify the timer
  // gating policy without mounting the full app tree.
  const FALLBACK_MS = 3000;

  function createHarness(): Harness {
    let splashHidden = false;
    let firstLoadDone = false;
    const hideSplash = jest.fn(() => {
      if (splashHidden) return;
      splashHidden = true;
    });
    return {
      hideSplash,
      isFirstLoadDone: () => firstLoadDone,
      signalFirstLoadEnd: () => {
        if (firstLoadDone) return;
        firstLoadDone = true;
        hideSplash();
      },
      armFallback: () => {
        const timer = setTimeout(() => {
          if (!firstLoadDone) hideSplash();
        }, FALLBACK_MS);
        return () => clearTimeout(timer);
      },
    };
  }

  it("hides the splash via onFirstLoadEnd before the fallback fires", () => {
    const h = createHarness();
    const cleanup = h.armFallback();

    jest.advanceTimersByTime(500);
    h.signalFirstLoadEnd();

    expect(h.hideSplash).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(FALLBACK_MS);
    expect(h.hideSplash).toHaveBeenCalledTimes(1);

    cleanup();
  });

  it("hides the splash via fallback when onFirstLoadEnd never fires", () => {
    const h = createHarness();
    h.armFallback();

    jest.advanceTimersByTime(FALLBACK_MS - 1);
    expect(h.hideSplash).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(h.hideSplash).toHaveBeenCalledTimes(1);
  });

  it("cancels the fallback when the effect cleanup runs before timeout", () => {
    const h = createHarness();
    const cleanup = h.armFallback();

    cleanup();
    jest.advanceTimersByTime(FALLBACK_MS * 2);

    expect(h.hideSplash).not.toHaveBeenCalled();
  });
});
