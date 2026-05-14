"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const MobileAppContext = createContext(false);

let hasLoggedLateAttach = false;

export function MobileAppProvider({ children }: { children: ReactNode }) {
  const [isMobileApp, setIsMobileApp] = useState(false);

  useEffect(() => {
    const detected = Boolean(window.ReactNativeWebView);
    if (!detected) return;

    setIsMobileApp(true);

    if (!hasLoggedLateAttach) {
      hasLoggedLateAttach = true;
      console.info("mobile_app.detection_late_attach", { detected: true });
    }
  }, []);

  const value = useMemo(() => isMobileApp, [isMobileApp]);

  return (
    <MobileAppContext.Provider value={value}>
      {children}
    </MobileAppContext.Provider>
  );
}

export function useIsMobileApp() {
  return useContext(MobileAppContext);
}
