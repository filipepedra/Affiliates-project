"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

const MobileAppContext = createContext(false);

export function MobileAppProvider({ children }: { children: ReactNode }) {
  const [isMobileApp, setIsMobileApp] = useState(false);

  useEffect(() => {
    if (!window.ReactNativeWebView) return;
    setIsMobileApp(true);
  }, []);

  return (
    <MobileAppContext.Provider value={isMobileApp}>
      {children}
    </MobileAppContext.Provider>
  );
}

export function useIsMobileApp() {
  return useContext(MobileAppContext);
}
