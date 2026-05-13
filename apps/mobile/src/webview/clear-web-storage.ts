export const WEB_STORAGE_CLEAR_SCRIPT = `(function(){
  try { localStorage.clear(); } catch (_) {}
  try { sessionStorage.clear(); } catch (_) {}
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      indexedDB.databases().then(function(dbs){
        (dbs || []).forEach(function(db){
          if (db && db.name) {
            try { indexedDB.deleteDatabase(db.name); } catch (_) {}
          }
        });
      }).catch(function(){});
    }
  } catch (_) {}
  true;
})();`;

type LogPrimitive = string | number | boolean;
type LogError = (
  event: string,
  fields?: Record<string, LogPrimitive | null | undefined>
) => void;

export function clearWebStorage(
  injectJavaScript: ((script: string) => void) | undefined,
  logError: LogError
): void {
  if (!injectJavaScript) {
    logError("webview.clear_web_storage_skipped_no_inject", {});
    return;
  }
  try {
    injectJavaScript(WEB_STORAGE_CLEAR_SCRIPT);
  } catch (error) {
    logError("webview.clear_web_storage_failed", {
      errorClass: error instanceof Error ? error.name : "unknown",
    });
  }
}
