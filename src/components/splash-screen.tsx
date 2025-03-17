"use client";

import { useState, useEffect } from "react";

export function SplashScreen() {
  const [show, setShow] = useState(true);

  useEffect(() => {
    // Only show splash screen in standalone mode (PWA)
    const isStandalone = window.matchMedia(
      "(display-mode: standalone)",
    ).matches;
    if (!isStandalone) {
      setShow(false);
      return;
    }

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
          <span className="text-4xl font-bold text-primary">OB</span>
        </div>
        <h1 className="mt-6 text-3xl font-bold text-white">OpenBank Brasil</h1>
        <p className="mt-2 text-primary-foreground/80">
          Sua solução Open Finance
        </p>
      </div>
    </div>
  );
}
