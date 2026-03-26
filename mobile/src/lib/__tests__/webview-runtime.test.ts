import {
  canRetryWebView,
  initialWebViewRuntimeState,
  MAX_WEBVIEW_RETRY_ATTEMPTS,
  webViewRuntimeReducer,
} from "../webview-runtime";

describe("webview runtime reducer", () => {
  test("stays loading until load success", () => {
    const loadingState = webViewRuntimeReducer(initialWebViewRuntimeState, {
      type: "WEBVIEW_LOAD_START",
    });

    expect(loadingState.phase).toBe("loading");

    const readyState = webViewRuntimeReducer(loadingState, {
      type: "WEBVIEW_LOAD_SUCCESS",
    });

    expect(readyState.phase).toBe("ready");
  });

  test("moves to error and keeps fallback reason", () => {
    const errorState = webViewRuntimeReducer(initialWebViewRuntimeState, {
      type: "WEBVIEW_LOAD_ERROR",
      reason: "load_error",
      code: -6,
    });

    expect(errorState.phase).toBe("error");
    expect(errorState.fallbackReason).toBe("load_error");
    expect(errorState.lastErrorCode).toBe(-6);
  });

  test("increments retry attempts on retry", () => {
    const firstRetry = webViewRuntimeReducer(initialWebViewRuntimeState, {
      type: "RETRY",
    });

    expect(firstRetry.retryAttempts).toBe(1);
    expect(firstRetry.phase).toBe("loading");
  });

  test("blocks retry when max attempts is reached", () => {
    const exhaustedState = {
      ...initialWebViewRuntimeState,
      phase: "error" as const,
      retryAttempts: MAX_WEBVIEW_RETRY_ATTEMPTS,
      fallbackReason: "load_error" as const,
      lastErrorCode: -1,
    };

    expect(canRetryWebView(exhaustedState)).toBe(false);
  });
});
