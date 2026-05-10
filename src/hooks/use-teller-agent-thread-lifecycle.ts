"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type ToolUIPart, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type TellerThread = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  metadata?: {
    active?: boolean;
    lastUserMessageAt?: string;
    selectedAt?: string;
    origin?: string;
  };
};

const CHAT_SEND_ERROR_MESSAGE =
  "Não consegui enviar sua mensagem. Tente novamente.";
const THREAD_OPERATION_ERROR_MESSAGE =
  "Não consegui atualizar suas conversas agora. Tente novamente.";
const ACTIVE_STREAM_REHYDRATION_INTERVAL_MS = 5_000;

function getMessageText(message: UIMessage) {
  const maybeMessage = message as UIMessage & {
    content?: unknown;
    parts?: Array<{ type?: string; text?: unknown }>;
  };

  if (typeof maybeMessage.content === "string") {
    return maybeMessage.content;
  }

  return (
    maybeMessage.parts
      ?.flatMap(part =>
        part.type === "text" && typeof part.text === "string" ? [part.text] : []
      )
      .join(" ") ?? ""
  );
}

function getLatestUserMessage(messages: UIMessage[]) {
  return [...messages].reverse().find(message => message.role === "user");
}

function canApplyPersistedStreamMessages(
  currentMessages: UIMessage[],
  persistedMessages: UIMessage[]
) {
  const latestUserMessage = getLatestUserMessage(currentMessages);
  const latestUserId = latestUserMessage?.id;
  const latestUserText = latestUserMessage
    ? getMessageText(latestUserMessage).trim()
    : "";

  if (!latestUserText) {
    return false;
  }

  const persistedUserMessageIndex = latestUserId
    ? persistedMessages.findIndex(
        message => message.role === "user" && message.id === latestUserId
      )
    : persistedMessages.findLastIndex(
        message =>
          message.role === "user" &&
          getMessageText(message).trim() === latestUserText
      );

  if (persistedUserMessageIndex === -1) {
    return false;
  }

  let hasFinalAssistantText = false;
  let hasActiveToolPart = false;

  for (const message of persistedMessages.slice(
    persistedUserMessageIndex + 1
  )) {
    if (message.role !== "assistant") {
      continue;
    }

    for (const part of message.parts ?? []) {
      if (part.type === "text") {
        hasFinalAssistantText =
          hasFinalAssistantText ||
          (typeof part.text === "string" && part.text.trim().length > 0);
        continue;
      }

      if (!part.type?.startsWith("tool-")) {
        continue;
      }

      const toolPart = part as ToolUIPart;
      const isTerminalToolPart =
        toolPart.state === "output-available" ||
        toolPart.state === "output-error" ||
        toolPart.output !== undefined ||
        Boolean(toolPart.errorText);

      if (!isTerminalToolPart) {
        hasActiveToolPart = true;
      }
    }
  }

  return hasFinalAssistantText && !hasActiveToolPart;
}

type UseTellerAgentThreadLifecycleOptions = {
  api: string;
  isOpen: boolean;
};

export function useTellerAgentThreadLifecycle({
  api,
  isOpen,
}: UseTellerAgentThreadLifecycleOptions) {
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [readyThreadId, setReadyThreadId] = useState<string | null>(null);
  const [threads, setThreads] = useState<TellerThread[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isComposerRecoveredAfterStream, setIsComposerRecoveredAfterStream] =
    useState(false);
  const [generationRunId, setGenerationRunId] = useState(0);
  const [progressMessageStartIndex, setProgressMessageStartIndex] = useState(0);

  const baseApi = api.replace(/\/$/, "");
  const bootstrappedThreadIdsRef = useRef(new Set<string>());
  const activeThreadIdRef = useRef(activeThreadId);
  const readyThreadIdRef = useRef(readyThreadId);
  const isHistoryOpenRef = useRef(isHistoryOpen);

  const handleChatSendError = useCallback(() => {
    setSendError(CHAT_SEND_ERROR_MESSAGE);
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api,
        prepareSendMessagesRequest: ({ messages }) => ({
          body: {
            messages,
            threadId: readyThreadIdRef.current,
          },
        }),
      }),
    [api]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    error: chatError,
    clearError,
  } = useChat({
    transport,
    onError: handleChatSendError,
  });
  const messagesRef = useRef(messages);
  const previousStatusRef = useRef(status);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    readyThreadIdRef.current = readyThreadId;
  }, [readyThreadId]);

  useEffect(() => {
    isHistoryOpenRef.current = isHistoryOpen;
  }, [isHistoryOpen]);

  useEffect(() => {
    if (chatError) {
      handleChatSendError();
    }
  }, [chatError, handleChatSendError]);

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

      return Array.isArray(hydratedMessages) ? hydratedMessages : [];
    },
    [baseApi]
  );

  const bootstrapThread = useCallback(
    async (threadId: string, signal?: AbortSignal) => {
      if (bootstrappedThreadIdsRef.current.has(threadId)) {
        return;
      }

      bootstrappedThreadIdsRef.current.add(threadId);
      setIsBootstrapping(true);

      try {
        const bootstrapResponse = await fetch(`${baseApi}/bootstrap`, {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ threadId }),
        });

        if (!bootstrapResponse.ok) {
          bootstrappedThreadIdsRef.current.delete(threadId);
          if (activeThreadIdRef.current === threadId) {
            setIsBootstrapping(false);
          }
          return;
        }

        const bootstrapMessages = await bootstrapResponse.json();

        if (
          activeThreadIdRef.current === threadId &&
          messagesRef.current.length === 0
        ) {
          const nextBootstrapMessages = Array.isArray(bootstrapMessages)
            ? bootstrapMessages
            : [];
          messagesRef.current = nextBootstrapMessages;
          setMessages(nextBootstrapMessages);
          setIsBootstrapping(false);
        } else if (activeThreadIdRef.current === threadId) {
          setIsBootstrapping(false);
        }
      } catch (error) {
        bootstrappedThreadIdsRef.current.delete(threadId);
        if (activeThreadIdRef.current === threadId) {
          setIsBootstrapping(false);
        }
        throw error;
      }
    },
    [baseApi, setMessages]
  );

  const activateThread = useCallback(
    async (
      threadId: string,
      signal?: AbortSignal,
      prefetchedMessages?: UIMessage[]
    ) => {
      readyThreadIdRef.current = null;
      activeThreadIdRef.current = threadId;
      setReadyThreadId(null);
      setActiveThreadId(threadId);
      setIsBootstrapping(false);
      messagesRef.current = [];
      setMessages([]);
      const nextMessages =
        prefetchedMessages ?? (await hydrateThreadMessages(threadId, signal));

      if (activeThreadIdRef.current === threadId) {
        messagesRef.current = nextMessages;
        setMessages(nextMessages);
        readyThreadIdRef.current = threadId;
        setReadyThreadId(threadId);
      }

      if (nextMessages.length === 0) {
        await bootstrapThread(threadId, signal);
      }
    },
    [bootstrapThread, hydrateThreadMessages, setMessages]
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const abortController = new AbortController();

    const resolveThread = async () => {
      try {
        const response = await fetch(`${baseApi}/threads/resolve`, {
          method: "POST",
          signal: abortController.signal,
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ entrypoint: "drawer" }),
        });

        if (!response.ok) {
          readyThreadIdRef.current = null;
          setReadyThreadId(null);
          setMessages([]);
          return;
        }

        const resolved = await response.json();
        const thread = resolved?.thread as TellerThread | null | undefined;
        const resolvedMessages = Array.isArray(resolved?.messages)
          ? (resolved.messages as UIMessage[])
          : undefined;

        if (!thread?.id) {
          activeThreadIdRef.current = null;
          readyThreadIdRef.current = null;
          setActiveThreadId(null);
          setReadyThreadId(null);
          setMessages([]);
          return;
        }

        await activateThread(
          thread.id,
          abortController.signal,
          resolvedMessages
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        if (messagesRef.current.length === 0) {
          setMessages([]);
        }
      }
    };

    void resolveThread();

    return () => {
      abortController.abort();
    };
  }, [activateThread, baseApi, isOpen, setMessages]);

  useEffect(() => {
    const previousStatus = previousStatusRef.current;

    previousStatusRef.current = status;

    if (previousStatus === "ready" || status !== "ready") {
      return;
    }

    const threadId = activeThreadIdRef.current;

    if (!threadId) {
      return;
    }

    const abortController = new AbortController();

    const rehydrateAfterStream = async () => {
      try {
        const persistedMessages = await hydrateThreadMessages(
          threadId,
          abortController.signal
        );

        if (activeThreadIdRef.current === threadId) {
          messagesRef.current = persistedMessages;
          setMessages(persistedMessages);
          setIsComposerRecoveredAfterStream(false);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    };

    void rehydrateAfterStream();

    return () => {
      abortController.abort();
    };
  }, [activeThreadId, hydrateThreadMessages, setMessages, status]);

  useEffect(() => {
    if (status === "ready") {
      setIsComposerRecoveredAfterStream(false);
      return;
    }

    const threadId = activeThreadIdRef.current;

    if (!threadId) {
      return;
    }

    const abortController = new AbortController();
    let hasAppliedPersistedMessages = false;
    let isRehydratingActiveStream = false;

    const reconcileActiveStream = async () => {
      if (hasAppliedPersistedMessages || isRehydratingActiveStream) {
        return;
      }

      isRehydratingActiveStream = true;

      try {
        const persistedMessages = await hydrateThreadMessages(
          threadId,
          abortController.signal
        );

        if (
          activeThreadIdRef.current === threadId &&
          canApplyPersistedStreamMessages(
            messagesRef.current,
            persistedMessages
          )
        ) {
          hasAppliedPersistedMessages = true;
          messagesRef.current = persistedMessages;
          setMessages(persistedMessages);
          setIsComposerRecoveredAfterStream(true);
          void stop();
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      } finally {
        isRehydratingActiveStream = false;
      }
    };

    const intervalId = window.setInterval(
      () => void reconcileActiveStream(),
      ACTIVE_STREAM_REHYDRATION_INTERVAL_MS
    );

    void reconcileActiveStream();

    return () => {
      window.clearInterval(intervalId);
      abortController.abort();
    };
  }, [activeThreadId, hydrateThreadMessages, setMessages, status, stop]);

  const isReady =
    (status === "ready" || isComposerRecoveredAfterStream) &&
    !!activeThreadId &&
    readyThreadId === activeThreadId;

  const handleSendMessage = useCallback(
    (input: string) => {
      if (!input.trim() || !isReady || !activeThreadId) {
        return false;
      }

      setSendError(null);
      clearError();
      setIsComposerRecoveredAfterStream(false);
      setProgressMessageStartIndex(messages.length);
      setGenerationRunId(currentRunId => currentRunId + 1);

      try {
        const sendResult = sendMessage({ text: input });
        void Promise.resolve(sendResult).catch(handleChatSendError);
      } catch {
        handleChatSendError();
      }

      return true;
    },
    [
      activeThreadId,
      clearError,
      handleChatSendError,
      isReady,
      messages.length,
      sendMessage,
    ]
  );

  const handleNewThread = useCallback(async () => {
    try {
      setSendError(null);
      const response = await fetch(`${baseApi}/threads`, {
        method: "POST",
      });

      if (!response.ok) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        console.error("[teller-agent][threads] Failed to create thread", {
          status: response.status,
        });
        return false;
      }

      const payload = await response.json();
      const thread = payload?.thread as TellerThread | undefined;

      if (!thread?.id) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        console.error(
          "[teller-agent][threads] Create thread response missing thread id"
        );
        return false;
      }

      setIsHistoryOpen(false);
      await activateThread(thread.id);
      return true;
    } catch (error) {
      setSendError(THREAD_OPERATION_ERROR_MESSAGE);
      console.error("[teller-agent][threads] Failed to create thread", error);
      return false;
    }
  }, [activateThread, baseApi]);

  const handleHistoryOpen = useCallback(async () => {
    try {
      setSendError(null);
      const response = await fetch(`${baseApi}/threads`);

      if (!response.ok) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        console.error("[teller-agent][threads] Failed to list threads", {
          status: response.status,
        });
        return false;
      }

      const payload = await response.json();
      setThreads(Array.isArray(payload?.threads) ? payload.threads : []);
      isHistoryOpenRef.current = true;
      setIsHistoryOpen(true);
      return true;
    } catch (error) {
      setSendError(THREAD_OPERATION_ERROR_MESSAGE);
      console.error("[teller-agent][threads] Failed to list threads", error);
      return false;
    }
  }, [baseApi]);

  const handleHistoryClose = useCallback(() => {
    isHistoryOpenRef.current = false;
    setIsHistoryOpen(false);
    setMessages(messagesRef.current);
  }, [setMessages]);

  const handleThreadSelect = useCallback(
    async (threadId: string) => {
      try {
        setSendError(null);
        const response = await fetch(
          `${baseApi}/threads/${encodeURIComponent(threadId)}/select`,
          {
            method: "POST",
          }
        );

        if (!response.ok) {
          if (isHistoryOpenRef.current) {
            setSendError(THREAD_OPERATION_ERROR_MESSAGE);
          }
          console.error("[teller-agent][threads] Failed to select thread", {
            threadId,
            status: response.status,
          });
          return;
        }

        isHistoryOpenRef.current = false;
        setIsHistoryOpen(false);
        await activateThread(threadId);
      } catch (error) {
        if (isHistoryOpenRef.current) {
          setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        }
        console.error("[teller-agent][threads] Failed to select thread", error);
        return;
      }
    },
    [activateThread, baseApi]
  );

  return {
    activeThreadId,
    readyThreadId,
    threads,
    isHistoryOpen,
    setIsHistoryOpen,
    isBootstrapping,
    sendError,
    setSendError,
    isComposerRecoveredAfterStream,
    generationRunId,
    progressMessageStartIndex,
    messages,
    status,
    isReady,
    handleSendMessage,
    handleNewThread,
    handleHistoryOpen,
    handleHistoryClose,
    handleThreadSelect,
  };
}
