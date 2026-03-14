"use client";

import { createContext, useContext } from "react";
import { UserSplitInfo } from "@/lib/api";

interface SplitModeContextValue {
  splitsByTransactionId: Record<string, UserSplitInfo>;
}

const SplitModeContext = createContext<SplitModeContextValue>({
  splitsByTransactionId: {},
});

export function useSplitMode() {
  return useContext(SplitModeContext);
}

export { SplitModeContext };
export type { SplitModeContextValue };
