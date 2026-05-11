"use client";

import type { ChatStatus, UIMessage } from "ai";
import {
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";

import { canApplyPersistedStreamMessages } from "./teller-agent-thread-message-recovery";

const ACTIVE_STREAM_REHYDRATION_INTERVAL_MS = 5_000;

type UseTellerAgentStreamRecoveryOptions = {
  activeThreadId: string | null;
  status: ChatStatus;
  hydrateThreadMessages: (
    threadId: string,
    signal?: AbortSignal
  ) => Promise<UIMessage[]>;
  messagesRef: MutableRefObject<UIMessage[]>;
  activeThreadIdRef: MutableRefObject<string | null>;
  setMessages: (messages: UIMessage[]) => void;
  setIsComposerRecoveredAfterStream: Dispatch<SetStateAction<boolean>>;
  stop: () => void;
};

export function useTellerAgentStreamRecovery({
  activeThreadId,
  status,
  hydrateThreadMessages,
  messagesRef,
  activeThreadIdRef,
  setMessages,
  setIsComposerRecoveredAfterStream,
  stop,
}: UseTellerAgentStreamRecoveryOptions) {
  const previousStatusRef = useRef(status);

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
  }, [
    activeThreadId,
    hydrateThreadMessages,
    setIsComposerRecoveredAfterStream,
    setMessages,
    status,
    activeThreadIdRef,
    messagesRef,
  ]);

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

    let timeoutId: number | null = null;

    const scheduleNextReconciliation = () => {
      if (
        abortController.signal.aborted ||
        hasAppliedPersistedMessages ||
        timeoutId !== null
      ) {
        return;
      }

      timeoutId = window.setTimeout(() => {
        timeoutId = null;
        void reconcileActiveStreamWithNextPoll();
      }, ACTIVE_STREAM_REHYDRATION_INTERVAL_MS);
    };

    const reconcileActiveStreamWithNextPoll = async () => {
      await reconcileActiveStream();
      scheduleNextReconciliation();
    };

    void reconcileActiveStreamWithNextPoll();

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }

      abortController.abort();
    };
  }, [
    activeThreadId,
    hydrateThreadMessages,
    messagesRef,
    activeThreadIdRef,
    setIsComposerRecoveredAfterStream,
    setMessages,
    status,
    stop,
  ]);
}
