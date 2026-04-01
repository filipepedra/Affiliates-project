"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect } from "react";
import { emitWebAuthState, emitWebReady } from "@/lib/mobile-bridge-events";

export function MobileBridgeAuthEmitter() {
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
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
