import {
  logInternal,
  logInternalError,
} from "../observability/internal-logger";
import { clearWebStorage } from "./clear-web-storage";

export type CookieManagerModule = {
  clearAll: (useWebKit?: boolean) => Promise<boolean>;
};

let cachedCookieManager: CookieManagerModule | null | undefined;

export function loadCookieManager(): CookieManagerModule | null {
  if (cachedCookieManager !== undefined) {
    return cachedCookieManager;
  }
  try {
    // The package ships a native module; if it isn't linked in the running
    // iOS/Android build (e.g. legacy dev client), fall back to JS-only clearCache.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@react-native-cookies/cookies");
    cachedCookieManager = (mod?.default ?? mod) as CookieManagerModule | null;
  } catch {
    cachedCookieManager = null;
  }
  return cachedCookieManager;
}

export function __resetCookieManagerCacheForTests(): void {
  cachedCookieManager = undefined;
}

export type ClearWebViewSessionDeps = {
  cookieManager: CookieManagerModule | null;
  clearCache?: (includeDiskFiles: boolean) => void;
  injectJavaScript?: (script: string) => void;
};

export async function performClearWebViewSession(
  deps: ClearWebViewSessionDeps
): Promise<void> {
  const { cookieManager, clearCache, injectJavaScript } = deps;
  if (cookieManager) {
    try {
      await cookieManager.clearAll(true);
    } catch (error) {
      logInternalError("webview.clear_cookies_failed", {
        errorClass: error instanceof Error ? error.name : "unknown",
      });
    }
  } else {
    logInternal("webview.clear_cookies_skipped_no_native_module");
  }
  try {
    clearCache?.(true);
  } catch (error) {
    logInternalError("webview.clear_cache_failed", {
      errorClass: error instanceof Error ? error.name : "unknown",
    });
  }
  clearWebStorage(injectJavaScript, logInternalError);
}
