"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type TouchEvent,
  type WheelEvent,
} from "react";
import { useStickToBottom } from "use-stick-to-bottom";

type UseStickToBottomGesturesOptions = {
  messages: unknown[];
  status: string;
};

export function useStickToBottomGestures({
  messages,
  status,
}: UseStickToBottomGesturesOptions) {
  const conversationStickToBottom = useStickToBottom({
    initial: "smooth",
    resize: "smooth",
  });
  const scrollConversationToBottom = conversationStickToBottom.scrollToBottom;
  const shouldStickToBottomAfterSendRef = useRef(false);
  const lastConversationTouchYRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!shouldStickToBottomAfterSendRef.current) {
      return;
    }

    const animation = status === "ready" ? "smooth" : "instant";
    const scrollResult = scrollConversationToBottom({
      animation,
      ignoreEscapes: true,
      duration: status === "ready" ? undefined : 350,
    });

    void Promise.resolve(scrollResult).catch(() => undefined);

    if (status !== "ready") {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      if (!shouldStickToBottomAfterSendRef.current) {
        return;
      }

      void Promise.resolve(
        scrollConversationToBottom({
          animation: "smooth",
          ignoreEscapes: true,
        })
      ).catch(() => undefined);
      shouldStickToBottomAfterSendRef.current = false;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [messages, scrollConversationToBottom, status]);

  const triggerSendScroll = useCallback(() => {
    shouldStickToBottomAfterSendRef.current = true;

    window.requestAnimationFrame(() => {
      if (!shouldStickToBottomAfterSendRef.current) {
        return;
      }

      void Promise.resolve(
        scrollConversationToBottom({
          animation: "instant",
          ignoreEscapes: true,
          duration: 350,
        })
      ).catch(() => undefined);
    });
  }, [scrollConversationToBottom]);

  const handleConversationWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      if (event.deltaY < 0) {
        shouldStickToBottomAfterSendRef.current = false;
      }
    },
    []
  );

  const handleConversationTouchStart = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      lastConversationTouchYRef.current = event.touches[0]?.clientY ?? null;
    },
    []
  );

  const handleConversationTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      const nextTouchY = event.touches[0]?.clientY;

      if (nextTouchY == null || lastConversationTouchYRef.current == null) {
        lastConversationTouchYRef.current = nextTouchY ?? null;
        return;
      }

      if (nextTouchY > lastConversationTouchYRef.current + 4) {
        shouldStickToBottomAfterSendRef.current = false;
      }

      lastConversationTouchYRef.current = nextTouchY;
    },
    []
  );

  const handleConversationTouchEnd = useCallback(() => {
    lastConversationTouchYRef.current = null;
  }, []);

  return {
    conversationStickToBottom,
    triggerSendScroll,
    handleConversationWheel,
    handleConversationTouchStart,
    handleConversationTouchMove,
    handleConversationTouchEnd,
  };
}
