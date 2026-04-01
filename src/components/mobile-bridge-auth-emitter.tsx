"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect } from "react";
import { emitWebAuthState, emitWebReady } from "@/lib/mobile-bridge-events";

export function MobileBridgeAuthEmitter() {
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    // In React StrictMode (development), this effect can run twice.
    // Native-side handshake dedupe/locks handle duplicate web.ready signals.
    emitWebReady(window.location.pathname);
  }, []);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    emitWebAuthState(Boolean(isSignedIn));
  }, [isLoaded, isSignedIn]);

  return null;
}
