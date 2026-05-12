"use client";

import { useEffect, useState } from "react";
import type { TellerAgentToolDebugMode } from "@/components/teller-agent-transcript";

const LOCAL_TOOL_DEBUG_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

export function getUserChatToolDebugModeForHostname(
  hostname: string | null | undefined
): TellerAgentToolDebugMode {
  return hostname && LOCAL_TOOL_DEBUG_HOSTNAMES.has(hostname)
    ? "full"
    : "summary";
}

export function useUserChatToolDebugMode(): TellerAgentToolDebugMode {
  const [toolDebugMode, setToolDebugMode] =
    useState<TellerAgentToolDebugMode>("summary");

  useEffect(() => {
    setToolDebugMode(
      getUserChatToolDebugModeForHostname(window.location.hostname)
    );
  }, []);

  return toolDebugMode;
}
