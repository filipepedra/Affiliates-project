"use client";

import { useState, useEffect } from "react";
import Image from "next/image";

export function SplashScreen() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Ensure we're on the client side
    if (typeof window === "undefined") return;

    // Only show splash screen in standalone mode (PWA)
    const isStandalone = window.matchMedia(
      "(display-mode: standalone)"
    ).matches;

    // Check if splash screen has already been shown in this session
    const hasShownSplashThisSession =
      sessionStorage.getItem("splashShownThisSession") === "true";

    if (!isStandalone || hasShownSplashThisSession) {
      setShow(false);
      return;
    }

    setShow(true);

    // Mark that we've shown the splash screen in this session
    sessionStorage.setItem("splashShownThisSession", "true");

    // Hide splash screen after a delay
    const timer = setTimeout(() => {
      setShow(false);
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-primary">
      <div className="flex flex-col items-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-white">
          <Image
            src="/icons/logo.svg"
            alt="Teller Logo"
            width={48}
            height={48}
            priority
          />
        </div>
        <h1 className="mt-6 text-3xl font-bold text-white">Teller</h1>
        <p className="mt-2 text-primary-foreground/80">
          Sua solução Open Finance
        </p>
      </div>
    </div>
  );
}
