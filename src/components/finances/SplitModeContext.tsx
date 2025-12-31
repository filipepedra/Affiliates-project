"use client";

import { createContext, useContext } from "react";
import { SplitViewMode, DEFAULT_SPLIT_VIEW_MODE } from "@/lib/split-view-utils";
import { UserSplitInfo } from "@/lib/api";

interface SplitModeContextValue {
  mode: SplitViewMode;
  splitsByTransactionId: Record<string, UserSplitInfo>;
}

const SplitModeContext = createContext<SplitModeContextValue>({
  mode: DEFAULT_SPLIT_VIEW_MODE,
  splitsByTransactionId: {},
});

export function useSplitMode() {
  return useContext(SplitModeContext);
}

export { SplitModeContext };
export type { SplitModeContextValue };
