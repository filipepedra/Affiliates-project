import {
  WEB_STORAGE_CLEAR_SCRIPT,
  clearWebStorage,
} from "../clear-web-storage";

describe("WEB_STORAGE_CLEAR_SCRIPT", () => {
  it("clears localStorage, sessionStorage and indexedDB databases", () => {
    expect(WEB_STORAGE_CLEAR_SCRIPT).toContain("localStorage.clear()");
    expect(WEB_STORAGE_CLEAR_SCRIPT).toContain("sessionStorage.clear()");
    expect(WEB_STORAGE_CLEAR_SCRIPT).toContain("indexedDB.databases()");
    expect(WEB_STORAGE_CLEAR_SCRIPT).toContain("indexedDB.deleteDatabase");
  });
});

describe("clearWebStorage", () => {
  it("invokes injectJavaScript with the cleanup script", () => {
    const inject = jest.fn();
    const logError = jest.fn();

    clearWebStorage(inject, logError);

    expect(inject).toHaveBeenCalledTimes(1);
    expect(inject).toHaveBeenCalledWith(WEB_STORAGE_CLEAR_SCRIPT);
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs and no-ops gracefully when injectJavaScript is unavailable", () => {
    const logError = jest.fn();

    expect(() => clearWebStorage(undefined, logError)).not.toThrow();
    expect(logError).toHaveBeenCalledWith(
      "webview.clear_web_storage_skipped_no_inject",
      {}
    );
  });

  it("logs and swallows errors from injectJavaScript", () => {
    const inject = jest.fn(() => {
      const error = new Error("boom");
      error.name = "InjectError";
      throw error;
    });
    const logError = jest.fn();

    expect(() => clearWebStorage(inject, logError)).not.toThrow();
    expect(logError).toHaveBeenCalledWith("webview.clear_web_storage_failed", {
      errorClass: "InjectError",
    });
  });
});
