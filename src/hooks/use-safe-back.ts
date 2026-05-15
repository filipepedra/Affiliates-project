"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";

// `window.history.length` includes forward entries and is shared with the
// containing tab session, so it can be > 1 even on a cold deep-link into the
// app. The check is a best-effort heuristic for the common case.
export function useSafeBack(fallback: string = "/") {
  const router = useRouter();

  return useCallback(() => {
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.push(fallback);
  }, [router, fallback]);
}
