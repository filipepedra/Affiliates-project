"use client";

import { useState, useEffect } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { WifiOff, Wifi } from "lucide-react";
import { FLOATING_BANNER_SAFE_BOTTOM_CLASS } from "@/components/layout-classes";

export function NetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    // Set initial state
    setIsOnline(navigator.onLine);

    // Add event listeners
    const handleOnline = () => {
      setIsOnline(true);
      setShowReconnected(true);
      setTimeout(() => setShowReconnected(false), 3000);
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (isOnline && !showReconnected) return null;

  return (
    <div
      className={`fixed ${FLOATING_BANNER_SAFE_BOTTOM_CLASS} left-4 right-4 z-50 md:left-auto md:right-4 md:w-80`}
    >
      {!isOnline ? (
        <Alert variant="destructive">
          <WifiOff className="h-4 w-4" />
          <AlertTitle>Sem conexão</AlertTitle>
          <AlertDescription>
            Você está offline. Algumas funcionalidades podem não estar
            disponíveis.
          </AlertDescription>
        </Alert>
      ) : showReconnected ? (
        <Alert>
          <Wifi className="h-4 w-4" />
          <AlertTitle>Conexão restaurada</AlertTitle>
          <AlertDescription>Você está online novamente.</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
