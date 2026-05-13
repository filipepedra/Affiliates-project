"use client";

import { cjk } from "@streamdown/cjk";
import { code } from "@streamdown/code";
import { math } from "@streamdown/math";
import { useEffect, useMemo, useState } from "react";
import type { PluginConfig } from "streamdown";

export const baseStreamdownPlugins = { cjk, code, math } satisfies PluginConfig;

let mermaidPluginPromise: Promise<PluginConfig["mermaid"]> | null = null;
let cachedMermaidPlugin: PluginConfig["mermaid"] | undefined;

export const hasMermaidFence = (children: unknown) =>
  typeof children === "string" && /```\s*mermaid\b/i.test(children);

const loadMermaidPlugin = () => {
  if (cachedMermaidPlugin) {
    return Promise.resolve(cachedMermaidPlugin);
  }

  mermaidPluginPromise ??= import("@streamdown/mermaid").then(module => {
    cachedMermaidPlugin = module.mermaid;
    return module.mermaid;
  });

  return mermaidPluginPromise;
};

export function useStreamdownPlugins(children: unknown) {
  const [mermaidPlugin, setMermaidPlugin] = useState<PluginConfig["mermaid"]>(
    () => cachedMermaidPlugin
  );
  const shouldLoadMermaid = !mermaidPlugin && hasMermaidFence(children);

  useEffect(() => {
    if (!shouldLoadMermaid || mermaidPlugin) {
      return;
    }

    let isMounted = true;

    loadMermaidPlugin().then(plugin => {
      if (isMounted) {
        setMermaidPlugin(() => plugin);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [shouldLoadMermaid, mermaidPlugin]);

  return useMemo(
    () =>
      mermaidPlugin
        ? { ...baseStreamdownPlugins, mermaid: mermaidPlugin }
        : baseStreamdownPlugins,
    [mermaidPlugin]
  );
}
