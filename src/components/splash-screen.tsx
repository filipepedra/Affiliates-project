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

    // Change status bar color to splash background when splash screen shows
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute("content", "#F2F4F7");
    }

    // Mark that we've shown the splash screen in this session
    sessionStorage.setItem("splashShownThisSession", "true");

    // Hide splash screen after a delay
    const timer = setTimeout(() => {
      setShow(false);
      // Reset status bar color to white when splash screen hides
      if (metaThemeColor) {
        metaThemeColor.setAttribute("content", "#FFFFFF");
      }
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  if (!show) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center"
      style={{ backgroundColor: "#F2F4F7" }}
    >
      <div className="flex flex-col items-center">
        <Image
          src="/icons/logo_positivo.svg"
          alt="Teller Logo"
          width={150}
          height={150}
          priority
        />
      </div>
    </div>
  );
}
