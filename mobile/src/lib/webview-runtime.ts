export type WebViewFallbackReason = "load_error" | "http_error";
export type WebViewPhase = "loading" | "ready" | "error";

export const MAX_WEBVIEW_RETRY_ATTEMPTS = 3;

export type WebViewRuntimeState = {
  phase: WebViewPhase;
  retryAttempts: number;
  fallbackReason: WebViewFallbackReason | null;
  lastErrorCode: number | null;
};

export const initialWebViewRuntimeState: WebViewRuntimeState = {
  phase: "loading",
  retryAttempts: 0,
  fallbackReason: null,
  lastErrorCode: null,
};

export type WebViewRuntimeAction =
  | { type: "WEBVIEW_LOAD_START" }
  | { type: "WEBVIEW_LOAD_SUCCESS" }
  | { type: "WEBVIEW_LOAD_ERROR"; reason: WebViewFallbackReason; code?: number }
  | { type: "RETRY" };

export function webViewRuntimeReducer(
  state: WebViewRuntimeState,
  action: WebViewRuntimeAction
): WebViewRuntimeState {
  switch (action.type) {
    case "WEBVIEW_LOAD_START":
      return {
        ...state,
        phase: "loading",
        fallbackReason: null,
        lastErrorCode: null,
      };
    case "WEBVIEW_LOAD_SUCCESS":
      return {
        ...state,
        phase: "ready",
        fallbackReason: null,
        lastErrorCode: null,
      };
    case "WEBVIEW_LOAD_ERROR":
      return {
        ...state,
        phase: "error",
        fallbackReason: action.reason,
        lastErrorCode: action.code ?? null,
      };
    case "RETRY":
      return {
        ...state,
        phase: "loading",
        retryAttempts: state.retryAttempts + 1,
        fallbackReason: null,
        lastErrorCode: null,
      };
    default:
      return state;
  }
}

export function canRetryWebView(
  state: WebViewRuntimeState,
  maxRetryAttempts: number = MAX_WEBVIEW_RETRY_ATTEMPTS
): boolean {
  return state.retryAttempts < maxRetryAttempts;
}
