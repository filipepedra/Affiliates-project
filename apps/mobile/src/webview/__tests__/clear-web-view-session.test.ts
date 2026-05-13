/* eslint-disable @typescript-eslint/no-require-imports */
import {
  performClearWebViewSession,
  __resetCookieManagerCacheForTests,
} from "../clear-web-view-session";
import { WEB_STORAGE_CLEAR_SCRIPT } from "../clear-web-storage";

describe("loadCookieManager", () => {
  beforeEach(() => {
    __resetCookieManagerCacheForTests();
    jest.resetModules();
  });

  it("returns the native module when @react-native-cookies/cookies is linked", () => {
    const fakeModule = { clearAll: jest.fn() };
    jest.doMock("@react-native-cookies/cookies", () => fakeModule, {
      virtual: true,
    });

    const {
      loadCookieManager: loadIsolated,
      __resetCookieManagerCacheForTests: resetIsolated,
    } = require("../clear-web-view-session");
    resetIsolated();

    expect(loadIsolated()).toBe(fakeModule);
  });

  it("returns null when @react-native-cookies/cookies throws on require (dev client without native module)", () => {
    jest.doMock(
      "@react-native-cookies/cookies",
      () => {
        throw new Error("native module not linked");
      },
      { virtual: true }
    );

    const {
      loadCookieManager: loadIsolated,
      __resetCookieManagerCacheForTests: resetIsolated,
    } = require("../clear-web-view-session");
    resetIsolated();

    expect(loadIsolated()).toBeNull();
  });

  it("caches the result across calls (does not re-require the native module)", () => {
    const fakeModule = { clearAll: jest.fn() };
    const factory = jest.fn(() => fakeModule);
    jest.doMock("@react-native-cookies/cookies", factory, { virtual: true });

    const {
      loadCookieManager: loadIsolated,
      __resetCookieManagerCacheForTests: resetIsolated,
    } = require("../clear-web-view-session");
    resetIsolated();

    const result1 = loadIsolated();
    const result2 = loadIsolated();

    expect(result1).toBe(fakeModule);
    expect(result2).toBe(fakeModule);
    expect(factory).toHaveBeenCalledTimes(1);
  });
});

describe("performClearWebViewSession", () => {
  let infoSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    infoSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("falls back to clearCache and logs when CookieManager is unavailable", async () => {
    const clearCache = jest.fn();
    const injectJavaScript = jest.fn();

    await performClearWebViewSession({
      cookieManager: null,
      clearCache,
      injectJavaScript,
    });

    expect(clearCache).toHaveBeenCalledWith(true);
    expect(injectJavaScript).toHaveBeenCalledWith(WEB_STORAGE_CLEAR_SCRIPT);
    expect(infoSpy).toHaveBeenCalledWith(
      "[mobile] webview.clear_cookies_skipped_no_native_module"
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("clears cookies via CookieManager when available", async () => {
    const clearAll = jest.fn().mockResolvedValue(true);
    const clearCache = jest.fn();
    const injectJavaScript = jest.fn();

    await performClearWebViewSession({
      cookieManager: { clearAll },
      clearCache,
      injectJavaScript,
    });

    expect(clearAll).toHaveBeenCalledWith(true);
    expect(clearCache).toHaveBeenCalledWith(true);
    expect(injectJavaScript).toHaveBeenCalledWith(WEB_STORAGE_CLEAR_SCRIPT);
    expect(infoSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("webview.clear_cookies_skipped_no_native_module")
    );
  });

  it("logs and continues when CookieManager.clearAll rejects", async () => {
    const error = new Error("boom");
    error.name = "CookieClearError";
    const clearAll = jest.fn().mockRejectedValue(error);
    const clearCache = jest.fn();
    const injectJavaScript = jest.fn();

    await performClearWebViewSession({
      cookieManager: { clearAll },
      clearCache,
      injectJavaScript,
    });

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("webview.clear_cookies_failed")
    );
    expect(clearCache).toHaveBeenCalledWith(true);
    expect(injectJavaScript).toHaveBeenCalledWith(WEB_STORAGE_CLEAR_SCRIPT);
  });

  it("logs and continues when clearCache throws", async () => {
    const clearCache = jest.fn(() => {
      const e = new Error("boom");
      e.name = "ClearCacheError";
      throw e;
    });
    const injectJavaScript = jest.fn();

    await performClearWebViewSession({
      cookieManager: null,
      clearCache,
      injectJavaScript,
    });

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("webview.clear_cache_failed")
    );
    expect(injectJavaScript).toHaveBeenCalledWith(WEB_STORAGE_CLEAR_SCRIPT);
  });

  it("does not throw when clearCache and injectJavaScript are undefined", async () => {
    await expect(
      performClearWebViewSession({
        cookieManager: null,
        clearCache: undefined,
        injectJavaScript: undefined,
      })
    ).resolves.toBeUndefined();
  });
});
