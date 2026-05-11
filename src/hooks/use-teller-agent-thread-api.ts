"use client";

import type { UIMessage } from "ai";
import { useCallback, useMemo } from "react";

import type { TellerThread } from "./teller-agent-thread-types";

type ThreadApiResult<T> = ({ ok: true } & T) | { ok: false; status?: number };

type ResolveThreadResult = ThreadApiResult<{
  thread?: TellerThread | null;
  messages?: UIMessage[];
}>;

type BootstrapThreadResult = ThreadApiResult<{
  messages: UIMessage[];
}>;

type CreateThreadResult = ThreadApiResult<{
  thread?: TellerThread;
}>;

type ListThreadsResult = ThreadApiResult<{
  threads: TellerThread[];
}>;

type SelectThreadResult = { ok: true } | { ok: false; status?: number };

export function useTellerAgentThreadApi(api: string) {
  const baseApi = useMemo(() => api.replace(/\/$/, ""), [api]);

  const hydrateThreadMessages = useCallback(
    async (threadId: string, signal?: AbortSignal) => {
      const response = await fetch(
        `${baseApi}?threadId=${encodeURIComponent(threadId)}`,
        { cache: "no-store", signal }
      );

      if (!response.ok) {
        return [];
      }

      const hydratedMessages = await response.json();

      return Array.isArray(hydratedMessages)
        ? (hydratedMessages as UIMessage[])
        : [];
    },
    [baseApi]
  );

  const bootstrapThreadMessages = useCallback(
    async (
      threadId: string,
      signal?: AbortSignal
    ): Promise<BootstrapThreadResult> => {
      const response = await fetch(`${baseApi}/bootstrap`, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ threadId }),
      });

      if (!response.ok) {
        return { ok: false, status: response.status };
      }

      const bootstrapMessages = await response.json();

      return {
        ok: true,
        messages: Array.isArray(bootstrapMessages)
          ? (bootstrapMessages as UIMessage[])
          : [],
      };
    },
    [baseApi]
  );

  const resolveDrawerThread = useCallback(
    async (signal?: AbortSignal): Promise<ResolveThreadResult> => {
      const response = await fetch(`${baseApi}/threads/resolve`, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ entrypoint: "drawer" }),
      });

      if (!response.ok) {
        return { ok: false, status: response.status };
      }

      const resolved = await response.json();

      return {
        ok: true,
        thread: resolved?.thread as TellerThread | null | undefined,
        messages: Array.isArray(resolved?.messages)
          ? (resolved.messages as UIMessage[])
          : undefined,
      };
    },
    [baseApi]
  );

  const createThread = useCallback(async (): Promise<CreateThreadResult> => {
    const response = await fetch(`${baseApi}/threads`, {
      method: "POST",
    });

    if (!response.ok) {
      return { ok: false, status: response.status };
    }

    const payload = await response.json();

    return {
      ok: true,
      thread: payload?.thread as TellerThread | undefined,
    };
  }, [baseApi]);

  const listThreads = useCallback(async (): Promise<ListThreadsResult> => {
    const response = await fetch(`${baseApi}/threads`);

    if (!response.ok) {
      return { ok: false, status: response.status };
    }

    const payload = await response.json();

    return {
      ok: true,
      threads: Array.isArray(payload?.threads)
        ? (payload.threads as TellerThread[])
        : [],
    };
  }, [baseApi]);

  const selectThread = useCallback(
    async (threadId: string): Promise<SelectThreadResult> => {
      const response = await fetch(
        `${baseApi}/threads/${encodeURIComponent(threadId)}/select`,
        {
          method: "POST",
        }
      );

      if (!response.ok) {
        return { ok: false, status: response.status };
      }

      return { ok: true };
    },
    [baseApi]
  );

  return {
    hydrateThreadMessages,
    bootstrapThreadMessages,
    resolveDrawerThread,
    createThread,
    listThreads,
    selectThread,
  };
}
