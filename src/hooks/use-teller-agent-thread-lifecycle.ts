"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useTellerAgentStreamRecovery } from "./use-teller-agent-stream-recovery";
import { useTellerAgentThreadApi } from "./use-teller-agent-thread-api";
import type { TellerThread } from "./teller-agent-thread-types";

export type { TellerThread } from "./teller-agent-thread-types";
export { canApplyPersistedStreamMessages } from "./teller-agent-thread-message-recovery";

const CHAT_SEND_ERROR_MESSAGE =
  "Não consegui enviar sua mensagem. Tente novamente.";
const THREAD_OPERATION_ERROR_MESSAGE =
  "Não consegui atualizar suas conversas agora. Tente novamente.";

type UseTellerAgentThreadLifecycleOptions = {
  api: string;
  isOpen: boolean;
};

type ActivateThreadOptions = {
  showBootstrappingWhileHydrating?: boolean;
};

/**
 * Public facade for the Teller Agent chat runtime. Smaller hooks own the API
 * wrapper and stream-recovery polling, while this facade coordinates thread
 * activation, history actions, readiness, and the shape consumed by
 * `AgentChatPage`.
 *
 * Readiness is scoped to the active thread: messages may render only after
 * `readyThreadId` matches `activeThreadId`, while late async responses are
 * guarded by synchronously updated refs before they can write messages.
 */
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

  const {
    hydrateThreadMessages,
    bootstrapThreadMessages,
    resolveDrawerThread,
    createThread,
    listThreads,
    selectThread,
  } = useTellerAgentThreadApi(api);
  const bootstrappedThreadIdsRef = useRef(new Set<string>());
  const activeThreadIdRef = useRef(activeThreadId);
  const readyThreadIdRef = useRef(readyThreadId);
  const isHistoryOpenRef = useRef(isHistoryOpen);

  // Async thread handlers read refs so late responses can be ignored before
  // React commits the matching state updates. Callbacks that initiate a thread
  // transition update these refs synchronously, and the effects below keep them
  // aligned with state for render-driven changes.

  const handleChatSendError = useCallback(() => {
    setSendError(CHAT_SEND_ERROR_MESSAGE);
  }, []);

  const failThreadOperation = useCallback(
    (label: string, payload?: unknown) => {
      setSendError(THREAD_OPERATION_ERROR_MESSAGE);

      if (payload === undefined) {
        console.error(`[teller-agent][threads] ${label}`);
        return;
      }

      console.error(`[teller-agent][threads] ${label}`, payload);
    },
    []
  );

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

  const bootstrapThread = useCallback(
    async (threadId: string, signal?: AbortSignal) => {
      if (bootstrappedThreadIdsRef.current.has(threadId)) {
        return;
      }

      bootstrappedThreadIdsRef.current.add(threadId);
      setIsBootstrapping(true);

      try {
        const bootstrapResult = await bootstrapThreadMessages(threadId, signal);

        if (!bootstrapResult.ok) {
          bootstrappedThreadIdsRef.current.delete(threadId);
          if (activeThreadIdRef.current === threadId) {
            setIsBootstrapping(false);
          }
          return;
        }

        if (
          activeThreadIdRef.current === threadId &&
          messagesRef.current.length === 0
        ) {
          messagesRef.current = bootstrapResult.messages;
          setMessages(bootstrapResult.messages);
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
    [bootstrapThreadMessages, setMessages]
  );

  const activateThread = useCallback(
    async (
      threadId: string,
      signal?: AbortSignal,
      prefetchedMessages?: UIMessage[],
      options: ActivateThreadOptions = {}
    ) => {
      readyThreadIdRef.current = null;
      activeThreadIdRef.current = threadId;
      setReadyThreadId(null);
      setActiveThreadId(threadId);
      setGenerationRunId(0);
      setProgressMessageStartIndex(0);
      setIsBootstrapping(Boolean(options.showBootstrappingWhileHydrating));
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

      if (activeThreadIdRef.current !== threadId) {
        return;
      }

      if (nextMessages.length === 0) {
        await bootstrapThread(threadId, signal);
        return;
      }

      setIsBootstrapping(false);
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
        activeThreadIdRef.current = null;
        readyThreadIdRef.current = null;
        messagesRef.current = [];
        setActiveThreadId(null);
        setReadyThreadId(null);
        setMessages([]);
        setIsBootstrapping(true);

        const resolved = await resolveDrawerThread(abortController.signal);

        if (!resolved.ok) {
          readyThreadIdRef.current = null;
          setReadyThreadId(null);
          setIsBootstrapping(false);

          if (messagesRef.current.length === 0) {
            setMessages([]);
          }

          return;
        }

        const thread = resolved.thread;

        if (!thread?.id) {
          activeThreadIdRef.current = null;
          readyThreadIdRef.current = null;
          setActiveThreadId(null);
          setReadyThreadId(null);
          setIsBootstrapping(false);
          setMessages([]);
          return;
        }

        await activateThread(
          thread.id,
          abortController.signal,
          resolved.messages,
          { showBootstrappingWhileHydrating: true }
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        setIsBootstrapping(false);

        if (messagesRef.current.length === 0) {
          setMessages([]);
        }
      }
    };

    void resolveThread();

    return () => {
      abortController.abort();
    };
  }, [activateThread, isOpen, resolveDrawerThread, setMessages]);

  useTellerAgentStreamRecovery({
    activeThreadId,
    status,
    hydrateThreadMessages,
    messagesRef,
    activeThreadIdRef,
    setMessages,
    setIsComposerRecoveredAfterStream,
    stop,
  });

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
      setProgressMessageStartIndex(messagesRef.current.length);
      setGenerationRunId(currentRunId => currentRunId + 1);

      try {
        const sendResult = sendMessage({ text: input });
        void Promise.resolve(sendResult).catch(handleChatSendError);
      } catch {
        handleChatSendError();
      }

      return true;
    },
    [activeThreadId, clearError, handleChatSendError, isReady, sendMessage]
  );

  const handleNewThread = useCallback(async () => {
    try {
      setSendError(null);
      const createResult = await createThread();

      if (!createResult.ok) {
        failThreadOperation("Failed to create thread", {
          status: createResult.status,
        });
        return false;
      }

      const thread = createResult.thread;

      if (!thread?.id) {
        failThreadOperation("Create thread response missing thread id");
        return false;
      }

      setIsHistoryOpen(false);
      void activateThread(thread.id, undefined, undefined, {
        showBootstrappingWhileHydrating: true,
      }).catch(error => {
        failThreadOperation("Failed to activate thread", error);
      });
      return true;
    } catch (error) {
      failThreadOperation("Failed to create thread", error);
      return false;
    }
  }, [activateThread, createThread, failThreadOperation]);

  const handleHistoryOpen = useCallback(async () => {
    try {
      setSendError(null);
      const listResult = await listThreads();

      if (!listResult.ok) {
        failThreadOperation("Failed to list threads", {
          status: listResult.status,
        });
        return false;
      }

      setThreads(listResult.threads);
      isHistoryOpenRef.current = true;
      setIsHistoryOpen(true);
      return true;
    } catch (error) {
      failThreadOperation("Failed to list threads", error);
      return false;
    }
  }, [failThreadOperation, listThreads]);

  const handleHistoryClose = useCallback(() => {
    isHistoryOpenRef.current = false;
    setIsHistoryOpen(false);
    setMessages(messagesRef.current);
  }, [setMessages]);

  const handleThreadSelect = useCallback(
    async (threadId: string) => {
      try {
        setSendError(null);
        const selectResult = await selectThread(threadId);

        if (!selectResult.ok) {
          if (isHistoryOpenRef.current) {
            failThreadOperation("Failed to select thread", {
              threadId,
              status: selectResult.status,
            });
          } else {
            console.error("[teller-agent][threads] Failed to select thread", {
              threadId,
              status: selectResult.status,
            });
          }
          return;
        }

        isHistoryOpenRef.current = false;
        setIsHistoryOpen(false);
        await activateThread(threadId);
      } catch (error) {
        if (isHistoryOpenRef.current) {
          failThreadOperation("Failed to select thread", error);
        } else {
          console.error(
            "[teller-agent][threads] Failed to select thread",
            error
          );
        }
        return;
      }
    },
    [activateThread, failThreadOperation, selectThread]
  );

  return {
    activeThreadId,
    threads,
    isHistoryOpen,
    setIsHistoryOpen,
    isBootstrapping,
    sendError,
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
