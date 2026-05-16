"use client";

import { useEffect, useState } from "react";
import type { TellerAgentToolDebugMode } from "@/components/teller-agent-transcript";

const LOCAL_TOOL_DEBUG_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

function normalizeHostname(hostname: string) {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

export function getUserChatToolDebugModeForHostname(
  hostname: string | null | undefined
): TellerAgentToolDebugMode {
  if (process.env.NODE_ENV === "production" || !hostname) {
    return "summary";
  }

  return LOCAL_TOOL_DEBUG_HOSTNAMES.has(normalizeHostname(hostname))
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
