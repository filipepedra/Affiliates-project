"use client";

import { useState, useEffect } from "react";
import Image from "next/image";

export function SplashScreen() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Ensure we're on the client side
    if (typeof window === "undefined") return;

    // FOR DEVELOPMENT: Always show splash screen
    // Comment out the conditions below to always show splash screen
    // const isStandalone = window.matchMedia(
    //   "(display-mode: standalone)"
    // ).matches;

    // const hasShownSplashThisSession =
    //   sessionStorage.getItem("splashShownThisSession") === "true";

    // if (!isStandalone || hasShownSplashThisSession) {
    //   setShow(false);
    //   return;
    // }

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
        <Image
          src="/icons/logo_negativo.svg"
          alt="Teller Logo"
          width={150}
          height={150}
          priority
        />
      </div>
    </div>
  );
}
