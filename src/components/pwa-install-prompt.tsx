"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Download, X } from "lucide-react";
import { FLOATING_BANNER_SAFE_BOTTOM_CLASS } from "@/components/layout-classes";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface WindowWithMSStream extends Window {
  MSStream?: unknown;
}

export function PWAInstallPrompt() {
  const [showPrompt, setShowPrompt] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent>();
  const [isIOS, setIsIOS] = useState(false);
  const [isSafari, setIsSafari] = useState(false);
  const [hidePWAInstallPrompt, setHidePWAInstallPrompt] = useState(false);

  const dismissPWAInstallPrompt = () => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("hidePWAInstallPrompt", "true");
      setHidePWAInstallPrompt(true);
    }
    setShowPrompt(false);
  };

  useEffect(() => {
    // Check sessionStorage on client side only
    if (typeof window !== "undefined") {
      const hidePrompt =
        sessionStorage.getItem("hidePWAInstallPrompt") === "true";
      setHidePWAInstallPrompt(hidePrompt);
    }

    // Check if on iOS
    const isIOSDevice =
      /iPad|iPhone|iPod/.test(navigator.userAgent) &&
      !(window as WindowWithMSStream).MSStream;

    // Check if using Safari
    const isSafariBrowser = /^((?!chrome|android).)*safari/i.test(
      navigator.userAgent
    );

    setIsIOS(isIOSDevice);
    setIsSafari(isSafariBrowser);

    // Check if already installed
    const isInstalled = window.matchMedia("(display-mode: standalone)").matches;
    if (isInstalled) {
      return;
    }

    // For non-iOS devices, use the beforeinstallprompt event
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowPrompt(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    // For iOS, show a custom prompt after a delay
    if (isIOSDevice) {
      const timer = setTimeout(() => {
        setShowPrompt(true);
      }, 3000);
      return () => clearTimeout(timer);
    }

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt && !isIOS) return;

    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        dismissPWAInstallPrompt();
      }
      setDeferredPrompt(undefined);
    }
  };

  if (!showPrompt || hidePWAInstallPrompt) return null;

  return (
    <Card
      className={`fixed ${FLOATING_BANNER_SAFE_BOTTOM_CLASS} left-4 right-4 z-50 bg-primary text-primary-foreground md:left-auto md:right-4 md:w-80`}
    >
      <CardContent className="p-4">
        <Button
          variant="ghost"
          size="icon"
          className="absolute right-2 top-2"
          onClick={dismissPWAInstallPrompt}
        >
          <X className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-3">
          <Download className="h-8 w-8" />
          <div>
            <h3 className="font-semibold">Instale o Teller</h3>
            <p className="text-sm">
              {isIOS
                ? isSafari
                  ? 'Toque em "Compartilhar" e depois "Adicionar à Tela de Início"'
                  : "Abra este site no Safari para instalar o app"
                : "Instale o app para acesso rápido e offline"}
            </p>
          </div>
        </div>
        {!isIOS && (
          <Button
            className="mt-3 w-full"
            variant="secondary"
            onClick={handleInstallClick}
          >
            Instalar App
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
